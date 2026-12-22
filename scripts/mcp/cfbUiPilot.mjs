import { createServer } from 'vite'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
const ORIGIN = 'http://127.0.0.1:4307'
const PANELS = Object.freeze({ buildings: '[data-tab="buildings"].tab-button', multiplayer: '#multiplayerToggle', map_settings: '#mapSettingsToggle', notifications: '#notificationHistoryBadge' })
const POWER = '.production-button[data-building-type="powerPlant"]'
const CIVILIAN = ['harvester', 'ambulance', 'fireEngine', 'rescueHelicopter']
const fail = pilotCode => Object.assign(new Error(pilotCode), { pilotCode })

// A separate localhost-only Vite instance and new blank browser context. Never
// attach to a user's browser, remote debugger, saved state or existing lobby.
export function createCfbUiPilot({ headless = false, allowCivilianBuild = false } = {}) {
  let vite, browser, context, page, opening, instanceId, usedQueue = false
  async function close() {
    await browser?.close().catch(() => {})
    await vite?.close().catch(() => {})
    browser = vite = context = page = null
  }
  async function open() {
    if (page) return
    if (opening) return opening
    opening = (async() => {
      // Vite must not see inherited app endpoint or API credentials.
      for (const name of Object.keys(process.env)) {
        if (/^(VITE_|UPSTASH_|TURN_|NETLIFY_|OPENAI_|GROK_|XAI_|ANTHROPIC_|STUN_|ICE_)/.test(name) || /(?:TOKEN|SECRET|PASSWORD|CREDENTIAL|API_KEY|ACCESS_KEY)/i.test(name)) delete process.env[name]
      }
      vite = await createServer({
        root,
        envDir: false,
        logLevel: 'silent',
        server: { host: '127.0.0.1', port: 4307, strictPort: true, hmr: false }
      })
      await vite.listen()
      browser = await chromium.launch({ channel: 'chrome', headless, args: ['--mute-audio'] })
      context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
      // Reject every non-local request, including hosted APIs or assets.
      // No signaling/relay is provided in this isolated pilot.
      await context.route('**/*', route => {
        const url = new URL(route.request().url())
        return url.origin === ORIGIN && !/^\/(?:api(?:\/|$)|\.netlify(?:\/|$))/.test(url.pathname) ? route.continue() : route.abort()
      })
      await context.addInitScript(() => {
        localStorage.setItem('cfb-story-intro-v1', 'seen')
        localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
        localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
        globalThis.__PLAYWRIGHT_MUTE_AUDIO__ = true
      })
      page = await context.newPage()
      await page.goto(ORIGIN + '/?seed=11&size=100&players=2', { waitUntil: 'domcontentloaded' })
      // Boot may briefly report gameStarted before the requested map and
      // instance identity are installed. Wait for the complete original scope
      // before capturing that identity; subsequent calls still fail closed.
      const ready = await page.waitForFunction(() => {
        const state = window.gameState
        const safe = state?.gameStarted === true && document.getElementById('loadingScreen')?.classList.contains('loading-screen--hidden') &&
          !state.replayMode && String(state.mapSeed) === '11' && state.mapTilesX === 100 && state.mapTilesY === 100 &&
          !state.multiplayerSession?.isRemote && state.multiplayerSession?.status !== 'connected' &&
          location.pathname === '/' && location.search === '?seed=11&size=100&players=2'
        return safe && state.gameInstanceId || false
      }, null, { timeout: 60000 })
      instanceId = await ready.jsonValue()
      await ready.dispose()
    })()
    try { await opening } catch (failure) { await close(); throw failure } finally { opening = null }
  }
  // The only permitted target is the browser page created above, at the exact
  // local origin and original query. If the owner navigates away, fail closed.
  async function check() {
    await open()
    if (page.url() !== ORIGIN + '/?seed=11&size=100&players=2') throw fail('UNSUPPORTED_SESSION')
    const current = await page.evaluate(expectedInstance => {
      const state = window.gameState
      return Boolean(state?.gameStarted && state.gameInstanceId === expectedInstance && !state.replayMode &&
        String(state.mapSeed) === '11' && state.mapTilesX === 100 && state.mapTilesY === 100 && !state.multiplayerSession?.isRemote &&
        state.multiplayerSession?.status !== 'connected' && !new URLSearchParams(location.search).has('invite'))
    }, instanceId)
    if (!current) throw fail('UNSUPPORTED_SESSION')
  }
  async function status() {
    return page.evaluate(() => {
      const state = window.gameState
      const version = document.getElementById('appVersion')?.textContent?.match(/\b\d+\.\d+\.\d+\b/)?.[0] || null
      return { version, role: 'isolated-local-host', connected: false, paused: state.gamePaused === true, ready: state.gameStarted === true }
    })
  }
  async function openPanel(name) {
    if (!Object.hasOwn(PANELS, name)) throw fail('LOCAL_UI_UNAVAILABLE')
    const locator = page.locator(PANELS[name])
    // Clicking an already-active Buildings tab triggers place-all-ready.
    // Avoid that behavior and all other toggle side effects.
    const active = name === 'buildings'
      ? await locator.evaluate(element => element.classList.contains('active'))
      : name === 'notifications'
        ? await page.locator('#notificationHistoryPanel.notif-history--open').count() > 0
        : await locator.getAttribute('aria-expanded') === 'true'
    if (!active) await locator.click({ timeout: 5000 })
    const opened = name === 'buildings'
      ? await locator.evaluate(element => element.classList.contains('active'))
      : name === 'notifications'
        ? await page.locator('#notificationHistoryPanel.notif-history--open').count() > 0
        : await locator.getAttribute('aria-expanded') === 'true'
    return { panel: name, open: opened }
  }
  async function yard() {
    return page.evaluate(() => {
      const state = window.gameState
      const canvas = document.getElementById('gameCanvas')
      const owner = state.humanPlayer
      const own = (state.buildings || []).find(item => item.type === 'constructionYard' && (item.owner === owner || (!item.owner && item.id === owner)))
      const viewport = { width: canvas.clientWidth, height: canvas.clientHeight }
      if (!own) return { yard: 'not_found', viewport, visible: false }
      const x = own.x * 32 - state.scrollOffset.x, y = own.y * 32 - state.scrollOffset.y
      const width = (own.width || 1) * 32, height = (own.height || 1) * 32
      const visible = x < viewport.width && y < viewport.height && x + width > 0 && y + height > 0
      return { yard: 'own_construction_yard', viewport, visible }
    })
  }
  async function selection() {
    return page.evaluate(types => {
      const owner = window.gameState.humanPlayer
      const selected = (window.selectedUnitsRef || []).filter(unit => unit.owner === owner && types.includes(unit.type))
      const counts = Object.fromEntries(types.map(type => [type, selected.filter(unit => unit.type === type).length]))
      return { civilianSelected: selected.length, counts }
    }, CIVILIAN)
  }
  async function notices() {
    // This only reads a visible local notification panel, and no free-text
    // values ever leave the browser. Exact allowed messages become fixed codes.
    return page.evaluate(() => {
      const panel = document.querySelector('#notificationHistoryPanel.notif-history--open')
      if (!panel) return { panelOpen: false, notices: [] }
      const allowed = {
        'Power Plant ready to place.': 'power_plant_ready',
        'Click on the map to place your Power Plant': 'power_plant_placement_mode',
        'Power Plant constructed': 'power_plant_constructed',
        'Power Plant placement blocked.': 'power_plant_placement_blocked',
        'Power Plant construction canceled': 'power_plant_canceled',
        'Cannot build while game is paused. Press Start to begin.': 'paused',
        'Cannot construct building: Construction Yard required.': 'construction_yard_required',
        'Building production paused: not enough money.': 'insufficient_money'
      }
      const values = [...panel.querySelectorAll('.notif-history__msg')].map(element => allowed[element.textContent?.trim()]).filter(value => typeof value === 'string')
      return { panelOpen: true, notices: values.slice(0, 10) }
    })
  }
  async function plant() {
    const value = await page.evaluate(selector => {
      const state = window.gameState
      const button = document.querySelector(selector)
      if (!button) return { available: false, ready: 0, queued: false, placementMode: false, paused: state.gamePaused === true }
      const count = name => {
        const counter = button.querySelector(name)
        return counter && getComputedStyle(counter).display !== 'none' ? Math.max(0, Math.min(99, Number(counter.textContent) || 0)) : 0
      }
      const ready = count('.ready-counter')
      const queued = button.classList.contains('active') || count('.batch-counter') > 0
      return {
        available: button.classList.contains('unlocked') && !button.disabled && !button.classList.contains('disabled'),
        ready, queued, placementMode: state.buildingPlacementMode === true && state.currentBuildingType === 'powerPlant',
        paused: state.gamePaused === true
      }
    }, POWER)
    const history = await notices()
    const latest = history.notices[0]
    return { ...value, lastError: ['power_plant_placement_blocked', 'paused', 'construction_yard_required', 'insufficient_money'].includes(latest) ? latest : null }
  }
  async function queueOne() {
    if (!allowCivilianBuild) throw fail('BUILD_NOT_AVAILABLE')
    if (usedQueue) throw fail('QUEUE_ALREADY_USED')
    const initial = await plant()
    if (initial.paused || !initial.available || initial.ready > 0 || initial.queued || initial.placementMode) throw fail('BUILD_NOT_AVAILABLE')
    if (await page.evaluate(() => window.gameState.buildingPlacementMode === true)) throw fail('BUILD_NOT_AVAILABLE')
    await openPanel('buildings')
    const beforeClick = await plant()
    if (beforeClick.paused || !beforeClick.available || beforeClick.ready || beforeClick.queued || beforeClick.placementMode) throw fail('BUILD_NOT_AVAILABLE')
    usedQueue = true // Never retry an uncertain mutating click.
    await page.locator(POWER).click({ timeout: 5000 })
    await page.waitForFunction(selector => {
      const button = document.querySelector(selector)
      return button?.classList.contains('active') || button?.classList.contains('ready-for-placement') ||
        Number(button?.querySelector('.ready-counter')?.textContent) > 0
    }, POWER, { timeout: 5000 }).catch(() => { throw fail('NOT_READY') })
    return { attemptedOnce: true, ...await plant() }
  }
  const handlers = { game_status: status, open_panel: input => openPanel(input.panel), own_yard_viewport: yard,
    civilian_selection: selection, power_plant_status: plant, neutral_notifications: notices, queue_one_power_plant: queueOne }
  return {
    async call(name, args) {
      if (!Object.hasOwn(handlers, name)) throw fail('LOCAL_UI_UNAVAILABLE')
      await check()
      return handlers[name](args)
    },
    close
  }
}

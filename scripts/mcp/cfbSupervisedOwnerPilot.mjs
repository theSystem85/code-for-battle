/* global window, document */
import process from 'node:process'
import { URL } from 'node:url'
import { createOwnerContextTracker, estimateOwnerContextSize } from './cfbCompactOwnerContext.mjs'
import { chromium } from 'playwright'
import { installSupervisedConsent, readSupervisedOwnerView } from './cfbSupervisedOwnerView.mjs'

const ORIGIN = 'http://127.0.0.1:4191'
const permitted = new Set(['session_status', 'own_economy', 'own_production_status', 'own_service_units', 'own_notifications', 'own_yard_viewport', 'own_context'])
const writable = new Set(['own_game_catalog', 'own_game_placement_options', 'own_game_blueprints', 'own_game_entities', 'own_game_action'])
const fail = pilotCode => Object.assign(new Error(pilotCode), { pilotCode })

// Connect only to the owner's already-started local CFB server. Launch a new
// blank, headed browser; joining or creating the game and granting read access
// are manual owner actions. Never accept a URL/invite/token through MCP.
export function createSupervisedOwnerPilot({ allowWrite = false } = {}) {
  let browser, context, page, opening
  const reader = createSupervisedOwnerReader({ getPage: () => page, allowWrite })
  async function close() {
    reader.reset()
    await browser?.close().catch(() => {})
    browser = context = page = null
  }
  async function open() {
    if (page) return
    if (opening) return opening
    opening = (async() => {
      for (const name of Object.keys(process.env)) {
        if (/^(VITE_|UPSTASH_|TURN_|NETLIFY_|OPENAI_|GROK_|XAI_|ANTHROPIC_|STUN_|ICE_)/.test(name) ||
          /(?:TOKEN|SECRET|PASSWORD|CREDENTIAL|API_KEY|ACCESS_KEY)/i.test(name)) delete process.env[name]
      }
      browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--mute-audio'] })
      context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
      // Normal owner-controlled CFB join uses same-origin signalling. MCP does
      // not generate invitations, perform network calls or export any headers.
      await context.route('**/*', route => {
        const url = new URL(route.request().url())
        if (url.origin !== ORIGIN) return route.abort()
        if (/^\/(?:api(?:\/|$)|\.netlify(?:\/|$))/.test(url.pathname) &&
            !/^\/api\/(?:signalling(?:\/|$)|game-instance(?:\/|$))/.test(url.pathname)) return route.abort()
        return route.continue()
      })
      await context.addInitScript(installSupervisedConsent, { allowWrite })
      page = await context.newPage()
      await page.goto(ORIGIN + '/', { waitUntil: 'domcontentloaded', timeout: 20000 })
      await page.waitForFunction(() => Boolean(window.gameState && document.getElementById('appVersion')), null, { timeout: 60000 })
    })()
    try { await opening } catch (error) { await close(); throw error } finally { opening = null }
  }
  return {
    async call(kind, args = {}) {
      if (!permitted.has(kind) && !(allowWrite && writable.has(kind))) throw fail('LOCAL_UI_UNAVAILABLE')
      await open()
      return reader.call(kind, args)
    },
    close
  }
}

// Shared fixed reader used by the real pilot and isolated loopback browser
// fixtures. No MCP argument can set its origin or supply a page.
export function createSupervisedOwnerReader({ getPage, origin = ORIGIN, allowWrite = false }) {
  const tracker = createOwnerContextTracker()
  const notifications = createOwnerContextTracker({ notificationOnly: true })
  const reset = () => { tracker.reset(); notifications.reset() }
  return {
    reset,
    async call(kind, args = {}) {
      if (!permitted.has(kind) && !(allowWrite && writable.has(kind))) throw fail('LOCAL_UI_UNAVAILABLE')
      const page = getPage()
      if (!page) { reset(); throw fail('NOT_READY') }
      // The exact trusted loopback origin is fixed and the owner binds one
      // current instance after manual join; query strings never leave browser.
      const current = new URL(page.url())
      if (current.origin !== origin || current.pathname !== '/') { reset(); throw fail('UNSUPPORTED_SESSION') }
      try {
        const result = writable.has(kind)
          ? await page.evaluate(({ kind, args }) => window.__CFB_SUPERVISED_GAME_CALL__?.(kind, args) || { error: 'WRITE_CONSENT_REQUIRED' }, { kind, args })
          : await page.evaluate(readSupervisedOwnerView, { kind })
        if (result?.error) throw fail(result.error)
        if (writable.has(kind) && estimateOwnerContextSize(result).bytes > 16_384) throw fail('LOCAL_UI_UNAVAILABLE')
        if (kind === 'session_status' && !result?.ready) reset()
        return kind === 'own_context' ? tracker.build(result, args) : kind === 'own_notifications' && result?.grant ? notifications.build(result, args) : result
      } catch (error) {
        // A rejected ordinary action does not revoke the read grant or either delta history.
        if (kind !== 'own_game_action' || !['BUILD_NOT_AVAILABLE', 'QUEUE_ALREADY_USED', 'INVALID_ACTION', 'DUPLICATE_REQUEST', 'GRANT_LIMIT', 'RATE_LIMIT', 'GAME_PAUSED', 'INVALID_POSITION', 'OUTSIDE_BUILD_RANGE', 'PLACEMENT_BLOCKED', 'PLACE_READY_FIRST', 'QUEUE_LIMIT', 'NOT_ACCEPTED', 'REPAIR_FULL_HEALTH', 'REPAIR_UNAVAILABLE', 'GROUP_LIMIT', 'DEPENDENT_PLANS', 'UNKNOWN_ENTITY'].includes(error?.pilotCode)) reset()
        throw error
      }
    }
  }
}

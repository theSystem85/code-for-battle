// Opt-in isolated CFB app browser E2E; only neutral saved-map/lobby lifecycle.
// No legacy signalling, hosted API, live ports, personal browser or GPU benchmark.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { handleResumableSessionRequest, RESUME_ROUTE } from '../netlify/functions/lib/resumableSessions.mjs'
import { createLocalResumableStore } from './lib/resumableSqliteStore.mjs'

if (process.env.CFB_RESUME_GAME_E2E !== '1') throw new Error('Explicit isolated game-test opt-in required')
for (const name of Object.keys(process.env)) if (name.startsWith('VITE_') || /^(?:UPSTASH_|TURN_|ICE_SERVERS$|STUN_HOST$)|^NETLIFY_BLOBS_CONTEXT$|^CFB_LIVE_UPDATE$/.test(name)) delete process.env[name]
delete process.env.CONTEXT
delete process.env.BRANCH
process.env.VITE_CFB_RESUMABLE_MULTIPLAYER = '1'
process.env.VITE_CFB_RESUMABLE_LOCAL_ONLY = '1'
process.env.VITE_HEADLESS_E2E_MUTE_AUDIO = '1'
const origin = 'http://127.0.0.1:4330'
const root = await mkdtemp(join(tmpdir(), 'cfb-resume-game-'))
const store = createLocalResumableStore({ directory: join(root, 'private-db') })
const contexts = new Set()
let vite
const labels = ['Neutral initial fixture', 'Neutral resumed fixture']
async function open(name, href = `${origin}/?size=32&players=2&seed=4`, waitGame = true) {
  const context = await chromium.launchPersistentContext(join(root, name), { headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--disable-gpu'], viewport: { width: 900, height: 650 }, serviceWorkers: 'block' })
  contexts.add(context)
  await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort())
  const page = await context.newPage()
  await page.addInitScript(() => { localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 })) })
  page.on('pageerror', error => console.error('Fixture page error:', error.message.split('\n')[0]))
  await page.goto(href, { waitUntil: 'domcontentloaded' })
  if (waitGame) {
    await page.waitForFunction(() => window.gameState?.gameStarted === true, null, { timeout: 60000 })
    await page.waitForFunction(() => document.querySelectorAll('#saveGamesList li').length >= 3, null, { timeout: 60000 })
  }
  return { context, page }
}
async function close(browser) { contexts.delete(browser.context); await browser.context.close() }
async function poll(page, predicate, arg, timeout = 30000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await page.evaluate(predicate, arg)) return
    await page.waitForTimeout(100)
  }
  throw new Error('Timed out waiting for fixture state')
}
async function save(page, label, clock, x, y, tileType) {
  await page.evaluate(({ label, clock, x, y, tileType }) => {
    const state = window.gameState
    state.gamePaused = true
    state.simulationTime = clock; state.gameTime = clock / 1000
    const tile = state.mapGrid[y][x]
    Object.assign(tile, { type: tileType, ore: false, oreDensity: 0, seedCrystal: false, seedCrystalDensity: 0 })
    const input = document.getElementById('saveLabelInput'); input.value = label
    document.getElementById('saveGameBtn').click()
  }, { label, clock, x, y, tileType })
  await poll(page, async label => {
    const { getSaveGames } = await import('/src/saveGame.js')
    return getSaveGames().some(entry => entry.label === label)
  }, label)
  // Refresh the actual save-list control; storage quota estimation can be slow in headless fixtures.
  await page.evaluate(() => document.getElementById('saveFileFormatSelect')?.dispatchEvent(new Event('change', { bubbles: true })))
}

async function restore(page, label, initial = false) {
  if (initial) page.once('dialog', dialog => dialog.accept('player2'))
  try { await page.waitForFunction(label => [...document.querySelectorAll('#saveGamesList li')].some(item => item.textContent.includes(label) && [...item.querySelectorAll('button')].some(button => button.textContent === 'Resume multiplayer')), label, { timeout: 10000 }) } catch(error) {
    console.log('Resume UI diagnostics:', await page.evaluate(async() => ({ enabled: (await import('/src/network/resumableGameRuntime.js')).resumableFeatureEnabled(), listSize: document.querySelectorAll('#saveGamesList li').length, hasSaveButton: Boolean(document.getElementById('saveGameBtn')) })))
    throw error
  }
  await page.evaluate(label => {
    const row = [...document.querySelectorAll('#saveGamesList li')].find(item => item.textContent.includes(label))
    const button = [...(row?.querySelectorAll('button') || [])].find(item => item.textContent === 'Resume multiplayer')
    if (!button) throw new Error('Resume multiplayer UI control is unavailable')
    button.click()
  }, label)
  await poll(page, async() => (await import('/src/network/resumableGameRuntime.js')).resumableHostView()?.status?.hostReady === true, null, 60000)
  assert.equal(await page.evaluate(() => window.gameState.gamePaused), true)
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('button')].find(item => item.textContent === 'Start together')?.disabled === true))
}
async function guestJoin(invite, name = 'guest') {
  const browser = await open(name, invite, false)
  await browser.page.waitForSelector('#remoteInviteSubmit', { state: 'visible', timeout: 60000 })
  await browser.page.locator('#remoteAliasInput').fill('Neutral Guest')
  await browser.page.locator('#remoteInviteSubmit').click()
  return browser
}
async function waitReady(host, guest, clock, x, y, tileType) {
  try {
    await poll(host.page, async() => (await import('/src/network/resumableGameRuntime.js')).resumableHostView()?.status?.seats.every(seat => seat.released || seat.ready) === true, null, 60000)
    await guest.page.waitForFunction(({ clock, x, y, tileType }) => window.gameState?.humanPlayer === 'player2' && window.gameState.gamePaused && window.gameState.simulationTime === clock && window.gameState.mapGrid[y]?.[x]?.type === tileType, { clock, x, y, tileType }, { timeout: 30000 })
  } catch (error) {
    const hostStatus = await host.page.evaluate(async() => { const s = (await import('/src/network/resumableGameRuntime.js')).resumableHostView()?.status; return s ? { state: s.state, generation: s.generation, hostReady: s.hostReady, seats: s.seats.map(({ partyId, claimed, ready, peer }) => ({ partyId, claimed, ready, hasPeer: Boolean(peer) })) } : null })
    const guestStatus = await guest.page.evaluate(() => ({ role: window.gameState?.multiplayerSession?.localRole, status: window.gameState?.multiplayerSession?.status, paused: window.gameState?.gamePaused, human: window.gameState?.humanPlayer, clock: window.gameState?.simulationTime, notification: document.querySelector('.notification')?.textContent || null, uiStatus: document.getElementById('remoteInviteStatus')?.textContent }))
    console.log('Readiness diagnostics (no credentials):', JSON.stringify({ hostStatus, guestStatus }))
    throw error
  }
  assert.equal(await host.page.evaluate(() => window.gameState.gamePaused), true)
  assert.equal(await host.page.evaluate(() => window.gameState.partyStates.find(seat => seat.partyId === 'player2').aiActive), false)
  const neutralStructures = () => [...(window.gameState.buildings || []), ...(window.gameState.factories || [])].filter(entity => entity.type === 'constructionYard').map(({ id, owner, x, y }) => JSON.stringify([id, owner, x, y])).sort()
  const hostYards = [...new Set(await host.page.evaluate(neutralStructures))]
  const guestYards = [...new Set(await guest.page.evaluate(neutralStructures))]
  assert.ok(hostYards.length > 0)
  assert.deepEqual(guestYards, hostYards)
}
async function startTogether(host, guest) {
  await host.page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find(item => item.textContent === 'Start together')
    if (!button || button.disabled) throw new Error('All-ready start control is unavailable')
    button.click()
  })
  await Promise.all([host.page.waitForFunction(() => window.gameState?.gamePaused === false, null, { timeout: 15000 }), guest.page.waitForFunction(() => window.gameState?.gamePaused === false, null, { timeout: 15000 })])
}

try {
  vite = await createServer({ envDir: false, server: { host: '127.0.0.1', port: 4330, strictPort: true }, plugins: [{ name: 'cfb-resume-isolated-backend', configureServer(server) {
    server.middlewares.use(async(req, res, next) => {
      if (!req.url?.startsWith('/api/')) return next()
      try {
        const path = new URL(req.url, origin).pathname
        if (path !== `/api${RESUME_ROUTE}`) { res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); res.end('{}'); return }
        const request = new Request(new URL(req.url, origin), { method: req.method, headers: req.headers, ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}) })
        const response = await handleResumableSessionRequest(request, store)
        res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(await response.text())
      } catch { res.statusCode = 500; res.end('Isolated fixture request failed') }
    })
  } }] })
  await vite.listen()
  let host = await open('host')
  await save(host.page, labels[0], 12345, 10, 10, 'water')
  await restore(host.page, labels[0], true)
  const invite = await host.page.evaluate(async() => (await import('/src/network/resumableGameRuntime.js')).resumableHostView().invitations[0].url)
  let guest = await guestJoin(invite)
  await waitReady(host, guest, 12345, 10, 10, 'water')
  // The legacy rematch/reset path must not replace an authenticated generation.
  assert.equal(await host.page.evaluate(async() => {
    const clock = window.gameState.simulationTime
    const savedTile = window.gameState.mapGrid[10][10].type
    const result = await window.gameInstance.resetGame()
    return result === false && window.gameState.gamePaused &&
      window.gameState.simulationTime === clock && window.gameState.mapGrid[10][10].type === savedTile
  }), true)
  await startTogether(host, guest)
  await save(host.page, labels[1], 23456, 11, 11, 'water')
  await host.page.evaluate(async() => { if (!await (await import('/src/network/resumableGameRuntime.js')).waitForResumableSaveBinding()) throw new Error('Private save binding not persisted') })
  await close(guest)
  await close(host)
  host = await open('host')
  await restore(host.page, labels[1])
  guest = await guestJoin(invite)
  await waitReady(host, guest, 23456, 11, 11, 'water')
  await startTogether(host, guest)
  guest.page.once('dialog', dialog => dialog.accept())
  await guest.page.evaluate(() => {
    const leave = [...document.querySelectorAll('button')].find(item => item.textContent === 'Leave saved match')
    if (!leave) throw new Error('Guest Leave saved match control missing')
    leave.click()
  })
  await poll(host.page, async() => { const s = (await import('/src/network/resumableGameRuntime.js')).resumableHostView()?.status; return s?.state === 'waiting' && window.gameState.gamePaused === true }, null, 15000)
  assert.equal(await host.page.evaluate(() => window.gameState.partyStates.find(seat => seat.partyId === 'player2').aiActive), false)
  host.page.once('dialog', dialog => dialog.accept())
  await host.page.evaluate(() => {
    const release = [...document.querySelectorAll('button')].find(item => item.textContent === 'Release seat')
    if (!release) throw new Error('Host Release seat control missing')
    release.click()
  })
  await poll(host.page, async() => (await import('/src/network/resumableGameRuntime.js')).resumableHostView()?.status?.seats.find(seat => seat.partyId === 'player2')?.released === true, null, 15000)
  assert.equal(await host.page.evaluate(() => window.gameState.partyStates.find(seat => seat.partyId === 'player2').aiActive), true)
  console.log('CFB saved multiplayer UI: same invitation, paused edited map/clock restoration, all-ready synchronized start, guest leave without AI fallback, and explicit host release passed.')
} finally {
  await Promise.all([...contexts].map(context => context.close().catch(() => {})))
  await vite?.close()
  store.close()
  await rm(root, { recursive: true, force: true })
}

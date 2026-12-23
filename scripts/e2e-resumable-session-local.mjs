// Actual isolated browser/IndexedDB/WebRTC protocol smoke, not a CFB gameplay
// or full save/load test. Runs only with explicit opt-in, never on live ports.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { handleResumableSessionRequest, RESUME_ROUTE } from '../netlify/functions/lib/resumableSessions.mjs'
import { createLocalResumableStore } from './lib/resumableSqliteStore.mjs'

if (process.env.CFB_RESUME_PROTOCOL_E2E !== '1') throw new Error('Explicit isolated protocol-test opt-in required')
const origin = 'http://127.0.0.1:4329'
const base = `${origin}/__resume-qa`
const root = await mkdtemp(join(tmpdir(), 'cfb-resume-browser-'))
const store = createLocalResumableStore({ directory: join(root, 'private-db') })
let vite
const contexts = new Set()
const save = '{"label":"Synthetic neutral lobby","state":{"gameState":{"gamePaused":true}}}'
const savedAt = Date.now()

async function open(name, href = base) {
  const context = await chromium.launchPersistentContext(join(root, name), { headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--disable-gpu'] })
  contexts.add(context)
  const page = await context.newPage()
  await page.goto(href)
  await page.evaluate(async() => {
    const { createResumableVault } = await import('/src/network/resumableVault.js')
    const { createResumableClient, parseResumableInvite, savedWorldFingerprint } = await import('/src/network/resumableClient.js')
    const vault = createResumableVault()
    window.fixture = { vault, api: createResumableClient({ vault }), parseResumableInvite, savedWorldFingerprint }
  })
  return { context, page }
}
async function close(browser) { contexts.delete(browser.context); await browser.context.close() }
async function awaitChannel(page) {
  await page.waitForFunction(() => window.fixtureChannel?.readyState === 'open', null, { timeout: 15000 })
}

try {
  vite = await createServer({ configFile: false, envDir: false, optimizeDeps: { noDiscovery: true, entries: [] }, server: { host: '127.0.0.1', port: 4329, strictPort: true }, plugins: [{ name: 'resumable-isolated-fixture', configureServer(server) {
    server.middlewares.use(async(req, res, next) => {
      const path = new URL(req.url || '/', origin).pathname
      if (path === '/__resume-qa') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><meta charset="utf-8"><title>Private resume protocol test</title><p>Neutral lobby protocol fixture.</p>'); return }
      if (path !== `/api${RESUME_ROUTE}`) return next()
      try {
        const request = new Request(new URL(req.url, origin), { method: req.method, headers: req.headers, ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}) })
        const response = await handleResumableSessionRequest(request, store)
        res.writeHead(response.status, Object.fromEntries(response.headers))
        res.end(await response.text())
      } catch { res.statusCode = 500; res.end('Isolated fixture request failed') }
    })
  } }] })
  await vite.listen()
  let host = await open('host')
  const created = await host.page.evaluate(async({ save, savedAt }) => {
    const { api, vault, savedWorldFingerprint } = window.fixture
    const world = await savedWorldFingerprint(save)
    const { binding, invitations } = await api.create('player1', ['player2'], world)
    await vault.bindSave('rts_save_fixture', { locator: binding.locator, hostParty: binding.partyId, world, saveTime: savedAt })
    return { binding, invite: invitations[0].url, world }
  }, { save, savedAt })
  const invite = new URL(created.invite)
  invite.pathname = '/__resume-qa'
  let guest = await open('guest', invite.href)
  const guestBinding = await guest.page.evaluate(async() => {
    const { api, parseResumableInvite } = window.fixture
    const binding = await api.claim(parseResumableInvite(location.href))
    const scrubbed = new URL(location.href); scrubbed.hash = ''; history.replaceState({}, '', scrubbed.href)
    return binding
  })
  assert.equal(guestBinding.partyId, 'player2')
  await close(host)
  await close(guest)
  // Reopen the same private browser profiles and encrypted IndexedDB stores.
  host = await open('host')
  guest = await open('guest', invite.href)
  const restored = await host.page.evaluate(async({ savedAt, world }) => window.fixture.api.beginSaved('rts_save_fixture', savedAt, world), { savedAt, world: created.world })
  assert.equal(restored.status.generation, 2)
  assert.equal(restored.status.state, 'waiting')
  const rejoining = await guest.page.evaluate(async() => {
    const invitation = window.fixture.parseResumableInvite(location.href)
    return window.fixture.api.existingGuest(invitation.locator, invitation.partyId)
  })
  assert.deepEqual(rejoining, guestBinding)
  const unrelated = await open('unrelated', invite.href)
  assert.ok(await unrelated.page.evaluate(async() => {
    const invitation = window.fixture.parseResumableInvite(location.href)
    try { await window.fixture.api.claim(invitation); return false } catch { return true }
  }))
  await close(unrelated)
  const peer = await guest.page.evaluate(async({ binding, generation }) => {
    const pc = new RTCPeerConnection({ iceServers: [] })
    window.fixturePeer = pc
    window.fixtureChannel = pc.createDataChannel('neutral-lobby')
    const connectionId = [...crypto.getRandomValues(new Uint8Array(16))].map(value => value.toString(16).padStart(2, '0')).join('')
    await pc.setLocalDescription(await pc.createOffer())
    if (pc.iceGatheringState !== 'complete') await new Promise(resolve => pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') resolve() }))
    await window.fixture.api.guestOffer(binding, generation, connectionId, 1, JSON.stringify(pc.localDescription))
    return connectionId
  }, { binding: rejoining, generation: 2 })
  await host.page.evaluate(async({ binding, generation, peer }) => {
    const status = await window.fixture.api.poll(binding)
    const offer = status.seats.find(seat => seat.partyId === 'player2').peer
    if (offer.connectionId !== peer) throw new Error('Mismatched fixture connection')
    const pc = new RTCPeerConnection({ iceServers: [] })
    window.fixturePeer = pc
    pc.addEventListener('datachannel', event => { window.fixtureChannel = event.channel; event.channel.addEventListener('message', msg => { if (msg.data === 'neutral-lobby-ready') window.fixtureReceived = true }) })
    await pc.setRemoteDescription(JSON.parse(offer.offer))
    await pc.setLocalDescription(await pc.createAnswer())
    if (pc.iceGatheringState !== 'complete') await new Promise(resolve => pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') resolve() }))
    await window.fixture.api.hostAnswer(binding, generation, 'player2', peer, 1, JSON.stringify(pc.localDescription))
  }, { binding: restored.binding, generation: 2, peer })
  await guest.page.evaluate(async(binding) => {
    const status = await window.fixture.api.poll(binding)
    await window.fixturePeer.setRemoteDescription(JSON.parse(status.seats[0].peer.answer))
  }, rejoining)
  await Promise.all([awaitChannel(host.page), awaitChannel(guest.page)])
  await guest.page.evaluate(() => window.fixtureChannel.send('neutral-lobby-ready'))
  await host.page.waitForFunction(() => window.fixtureReceived === true)
  await host.page.evaluate(async({ binding, world }) => window.fixture.api.hostReady(binding, 2, world), { binding: restored.binding, world: created.world })
  assert.ok(await host.page.evaluate(async(binding) => { try { await window.fixture.api.start(binding, 2); return false } catch { return true } }, restored.binding))
  await guest.page.evaluate(async({ binding, peer, world }) => window.fixture.api.guestReady(binding, 2, peer, world), { binding: rejoining, peer, world: created.world })
  assert.equal(await host.page.evaluate(async(binding) => (await window.fixture.api.start(binding, 2)).state, restored.binding), 'running')
  assert.equal(await guest.page.evaluate(async(binding) => (await window.fixture.api.poll(binding)).state, rejoining), 'running')
  assert.equal(await guest.page.evaluate(async({ binding, peer }) => (await window.fixture.api.leave(binding, 2, peer)).state, { binding: rejoining, peer }), 'waiting')
  await host.page.evaluate(async(binding) => { await window.fixture.api.release(binding, 2, 'player2'); await window.fixture.api.revoke(binding, 2) }, restored.binding)
  console.log('Isolated browser protocol: protected profiles reopened, same authorized locator and seat, actual neutral WebRTC channel, readiness barrier and unrelated-browser claim denial passed.')
} finally {
  await Promise.all([...contexts].map(context => context.close().catch(() => {})))
  await vite?.close()
  store.close()
  await rm(root, { recursive: true, force: true })
}

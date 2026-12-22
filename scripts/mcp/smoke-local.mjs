import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'

const command = fileURLToPath(new URL('../mcp-cfb-local.mjs', import.meta.url))
const server = spawn(process.execPath, [command, '--headless', '--allow-civilian-build'], { stdio: ['pipe', 'pipe', 'pipe'] })
server.stderr.resume()
const pending = new Map()
const lines = createInterface({ input: server.stdout })
let requests = 0, exited = false
const exit = new Promise(resolve => server.once('exit', (code, signal) => { exited = true; resolve({ code, signal }) }))
let unexpected = false
lines.on('line', line => {
  let response
  try { response = JSON.parse(line) } catch { unexpected = true; return }
  const callback = pending.get(response.id)
  if (callback) callback(response)
  else unexpected = true
})
function request(method, params = {}) {
  const id = ++requests
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error('MCP request timed out: ' + method)) }, 90000)
    pending.set(id, response => { clearTimeout(timeout); pending.delete(id); resolve(response) })
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
}
async function call(name, args = {}) {
  const reply = await request('tools/call', { name, arguments: args })
  assert.ok(reply.result && !reply.result.isError, JSON.stringify(reply))
  return JSON.parse(reply.result.content[0].text)
}
try {
  assert.equal((await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'cfb-local-smoke', version: '1' } })).result.protocolVersion, '2025-11-25')
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  const listing = await request('tools/list')
  assert.deepEqual(listing.result.tools.map(tool => tool.name), ['game_status', 'open_panel', 'own_yard_viewport', 'civilian_selection', 'power_plant_status', 'neutral_notifications', 'queue_one_power_plant'])
  assert.equal((await request('tools/call', { name: 'eval', arguments: { code: 'x' } })).error.code, -32602)
  assert.equal((await request('tools/call', { name: 'game_status', arguments: { url: 'https://other.invalid' } })).error.code, -32602)
  const status = await call('game_status')
  assert.equal(status.role, 'isolated-local-host')
  assert.equal(status.connected, false)
  assert.equal(status.ready, true)
  assert.ok(status.version)
  const lobby = await call('open_panel', { panel: 'multiplayer' })
  assert.equal(lobby.open, true)
  const yard = await call('own_yard_viewport')
  assert.equal(yard.yard, 'own_construction_yard')
  assert.ok(yard.viewport.width > 0 && yard.viewport.height > 0)
  assert.equal(typeof yard.visible, 'boolean')
  const selection = await call('civilian_selection')
  assert.equal(selection.civilianSelected, 0)
  assert.equal((await call('open_panel', { panel: 'buildings' })).open, true)
  const before = await call('power_plant_status')
  assert.equal(before.ready, 0)
  assert.equal(before.available, true)
  assert.equal(before.paused, false)
  const queued = await call('queue_one_power_plant')
  assert.equal(queued.attemptedOnce, true)
  assert.ok(queued.queued || queued.ready > 0)
  let after
  for (let i = 0; i < 30; i++) {
    after = await call('power_plant_status')
    if (after.ready > 0) break
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.equal(after.ready, 1)
  assert.equal((await call('open_panel', { panel: 'buildings' })).open, true)
  // Already-active Buildings tab must not trigger the game's place-all behavior.
  assert.equal((await call('power_plant_status')).ready, 1)
  assert.equal((await call('open_panel', { panel: 'notifications' })).open, true)
  const notices = await call('neutral_notifications')
  assert.ok(notices.notices.includes('power_plant_ready'))
  const repeat = await request('tools/call', { name: 'queue_one_power_plant', arguments: {} })
  assert.equal(repeat.result.isError, true)
  assert.equal(JSON.parse(repeat.result.content[0].text).error, 'QUEUE_ALREADY_USED')
  assert.equal(unexpected, false)
  console.log(JSON.stringify({ protocol: '2025-11-25', tools: listing.result.tools.length, status, lobby, yard, selection, before, queued, after, notices, boundedQueue: true }))
} finally {
  server.stdin.end()
  const timer = setTimeout(() => { if (!exited) server.kill('SIGTERM') }, 8000)
  const outcome = await exit
  clearTimeout(timer)
  assert.equal(outcome.code, 0, 'Local MCP process did not close normally')
}

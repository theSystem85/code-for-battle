#!/usr/bin/env node
/* global process, Buffer, console */

// MCP stdio only. Keep stdout exclusively for newline-delimited JSON-RPC.
import { createInterface } from 'node:readline'
import { createCfbMcpProtocol } from './mcp/cfbProtocol.mjs'

const args = new Set(process.argv.slice(2))
const supervised = args.has('--supervised-lan')
const allowWrite = args.has('--allow-game-write')
if ([...args].some(arg => !['--headless', '--allow-civilian-build', '--supervised-lan', '--allow-game-write'].includes(arg)) ||
  (supervised && (args.has('--headless') || args.has('--allow-civilian-build'))) || (allowWrite && !supervised)) {
  console.error('Use --headless / --allow-civilian-build for the isolated pilot, or --supervised-lan alone for headed read-only owner consent; add --allow-game-write for separate command consent.')
  process.exit(2)
}
console.log = (...values) => console.error(...values)
console.info = (...values) => console.error(...values)
const adapter = supervised
  ? (await import('./mcp/cfbSupervisedOwnerPilot.mjs')).createSupervisedOwnerPilot({ allowWrite })
  : (await import('./mcp/cfbUiPilot.mjs')).createCfbUiPilot({ headless: args.has('--headless'), allowCivilianBuild: args.has('--allow-civilian-build') })
const handle = createCfbMcpProtocol({ adapter, allowCivilianBuild: args.has('--allow-civilian-build'), supervised, allowWrite })
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
let closing = false
async function close() {
  if (closing) return
  closing = true
  lines.close()
  await adapter.close()
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void close().finally(() => process.exit(0)) })

try {
  // Serialize all calls so a read and a UI change cannot interleave.
  for await (const line of lines) {
    let reply
    if (Buffer.byteLength(line) > 16384) {
      reply = { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }
    } else {
      try { reply = await handle(JSON.parse(line)) } catch {
        reply = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid message' } }
      }
    }
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n')
  }
} finally { await close() }

#!/usr/bin/env node
// MCP stdio only. Keep stdout exclusively for newline-delimited JSON-RPC.
import { createInterface } from 'node:readline'
import { createCfbMcpProtocol } from './mcp/cfbProtocol.mjs'

const args = new Set(process.argv.slice(2))
if ([...args].some(arg => !['--headless', '--allow-civilian-build'].includes(arg))) {
  console.error('Only --headless and --allow-civilian-build are supported.')
  process.exit(2)
}
console.log = (...values) => console.error(...values)
console.info = (...values) => console.error(...values)
const { createCfbUiPilot } = await import('./mcp/cfbUiPilot.mjs')
const adapter = createCfbUiPilot({ headless: args.has('--headless'), allowCivilianBuild: args.has('--allow-civilian-build') })
const handle = createCfbMcpProtocol({ adapter, allowCivilianBuild: args.has('--allow-civilian-build') })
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

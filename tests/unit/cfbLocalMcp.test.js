import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCfbMcpProtocol } from '../../scripts/mcp/cfbProtocol.mjs'

const rpc = (method, params = {}, id = 1) => ({ jsonrpc: '2.0', id, method, params })
async function connect(handle) {
  await handle(rpc('initialize', { protocolVersion: '2025-11-25' }))
  await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })
}

describe('scoped local CFB MCP protocol', () => {
  let adapter
  beforeEach(() => {
    adapter = { call: vi.fn(async() => ({ ready: true })) }
  })

  it('[U09340] negotiates stdio tools and keeps civilian queue opt-in', async() => {
    const handle = createCfbMcpProtocol({ adapter })
    const init = await handle(rpc('initialize', { protocolVersion: '2025-11-25' }))
    expect(init.result.protocolVersion).toBe('2025-11-25')
    expect((await handle(rpc('tools/list'))).error.code).toBe(-32000)
    await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })
    const { result } = await handle(rpc('tools/list'))
    expect(result.tools.map(tool => tool.name)).toEqual([
      'game_status', 'open_panel', 'own_yard_viewport', 'civilian_selection', 'power_plant_status', 'neutral_notifications'
    ])
    expect((await handle(rpc('tools/call', { name: 'queue_one_power_plant' }))).error.code).toBe(-32602)
    expect(adapter.call).not.toHaveBeenCalled()
  })

  it('[U09341] rejects arbitrary tools, URLs, scripts, extra arguments and unknown panels', async() => {
    const handle = createCfbMcpProtocol({ adapter, allowCivilianBuild: true })
    await connect(handle)
    for (const [name, args] of [
      ['eval', { code: 'x' }], ['attack', {}], ['game_status', { url: 'https://other.invalid' }],
      ['open_panel', { panel: 'settings', script: 'x' }], ['open_panel', { panel: 'map_editor' }],
      ['queue_one_power_plant', { count: 10 }], ['power_plant_status', ['x']]
    ]) {
      expect((await handle(rpc('tools/call', { name, arguments: args }))).error.code).toBe(-32602)
    }
    expect(adapter.call).not.toHaveBeenCalled()
  })

  it('[U09342] returns structured local results and redacts raw failures', async() => {
    const handle = createCfbMcpProtocol({ adapter, allowCivilianBuild: true })
    await connect(handle)
    const response = await handle(rpc('tools/call', { name: 'open_panel', arguments: { panel: 'buildings' } }))
    expect(JSON.parse(response.result.content[0].text)).toEqual({ ready: true })
    expect(adapter.call).toHaveBeenCalledWith('open_panel', { panel: 'buildings' })
    adapter.call.mockRejectedValueOnce(new Error('secret path and credential'))
    const failed = await handle(rpc('tools/call', { name: 'game_status' }))
    expect(failed.result.isError).toBe(true)
    expect(failed.result.content[0].text).toBe('{"error":"LOCAL_UI_UNAVAILABLE"}')
    expect((await handle(rpc('shell/execute'))).error.code).toBe(-32601)
  })
})

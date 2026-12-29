import { afterEach, describe, expect, it, vi } from 'vitest'
import { getGatewayNetworkPermission, discoverLocalModels, normalizeLocalEndpoint, requestLocalDecision, requestLocalText, testLocalModel } from '../../src/ai/localModelEndpoint.js'
import { buildOwnEconomySummary, configuredLocalCommentary, previewOrdinaryEconomyDecision, requestOwnEconomyCommentary } from '../../src/ai/localEconomyModel.js'

const openai = { provider: 'openai-compatible', baseUrl: 'http://10.12.0.4:8000/v1' }
const jev = { provider: 'jev-decision', baseUrl: 'http://127.0.0.1:8021' }
const ollama = { provider: 'ollama', baseUrl: 'http://localhost:11434/' }
const own = { gameStarted: true, humanPlayer: 'player1', money: 123, playerPowerSupply: -50, playerTotalPowerProduction: 100, playerPowerConsumption: 150,
  buildings: [{ owner: 'player1', type: 'powerPlant', health: 100, x: 1 }, { owner: 'player2', type: 'oreRefinery', health: 100, x: 9 }] }
const units = [{ owner: 'player1', type: 'harvester', health: 100, id: 'hidden' }, { owner: 'player2', type: 'ambulance', health: 100 }]
const mockFetch = payload => vi.stubGlobal('fetch', vi.fn(async() => Response.json(payload)))
afterEach(() => vi.unstubAllGlobals())

describe('private local model settings and bounded choices', () => {
  it('[U99940] normalizes only allowed private protocols and excludes credentials/public hosts', () => {
    expect(normalizeLocalEndpoint(openai.provider, 'http://10.12.0.4:8000')).toEqual(openai)
    expect(normalizeLocalEndpoint(ollama.provider, ollama.baseUrl).baseUrl).toBe('http://localhost:11434')
    expect(normalizeLocalEndpoint(jev.provider, jev.baseUrl).baseUrl).toBe('http://127.0.0.1:8021/v1')
    for (const base of ['https://example.com/v1', 'http://user:pass@localhost/v1', 'http://localhost/v1?x=y', 'file:///tmp/x', 'http://localhost/arbitrary', 'http://192.168.0.1/v1#x']) {
      expect(normalizeLocalEndpoint(openai.provider, base)).toBeNull()
    }
  })
  it('[U99941] discovers OpenAI and Ollama IDs without cookies, credentials or redirects', async() => {
    mockFetch({ data: [{ id: 'qwen-local' }, { id: 'qwen-local' }, { id: '' }] })
    expect(await discoverLocalModels(openai)).toEqual(['qwen-local'])
    expect(fetch).toHaveBeenCalledWith(openai.baseUrl + '/models', expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
    mockFetch({ models: [{ name: 'local-chat' }] })
    expect(await discoverLocalModels(ollama)).toEqual(['local-chat'])
    expect(fetch.mock.calls[0][0]).toBe('http://localhost:11434/api/tags')
  })
  it('[U99942] uses typed JEV info instead of invented model list, and rejects chat mode', async() => {
    mockFetch({ temperatures: { choice: 1 } })
    expect(await discoverLocalModels(jev)).toEqual([])
    expect(fetch.mock.calls[0][0]).toBe('http://127.0.0.1:8021/v1/decide/info')
    await expect(requestLocalText(jev, { model: 'jev' })).rejects.toThrow('Invalid local endpoint')
  })
  it('[U99953] accepts the guarded JEV identity on exact 404 fallback only; never retries auth or browser denial', async() => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(Response.json({ model: 'JEV-35B mlx 4bit mixed', peak_memory_gb: 22.75, idle_exit_min: 10 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await discoverLocalModels(jev)).toEqual(['JEV-35B mlx 4bit mixed'])
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual(['http://127.0.0.1:8021/v1/decide/info', 'http://127.0.0.1:8021/health'])
    vi.stubGlobal('fetch', vi.fn(async() => new Response('', { status: 403 })))
    await expect(discoverLocalModels(jev)).rejects.toThrow('HTTP 403')
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(Response.json({ model: 'other' })))
    await expect(discoverLocalModels(jev)).rejects.toThrow('Unrecognized guarded JEV')
  })
  it('[U99943] sends exact benign JEV choice request and rejects mismatched choices/probabilities', async() => {
    mockFetch({ choice: 'yes', choice_index: 0, probabilities: [.9, .1], options: ['yes', 'no'] })
    expect(await testLocalModel(jev, '')).toBe(true)
    const request = fetch.mock.calls[0][1]
    expect(JSON.parse(request.body)).toEqual({ kind: 'choice', state: JSON.stringify({ generatedPower: 100, consumedPower: 150 }), question: 'Does consumption exceed generation?', options: ['yes', 'no'] })
    mockFetch({ choice: 'yes', choice_index: 1, probabilities: [.9, .1], options: ['yes', 'no'] })
    expect(await testLocalModel(jev, '')).toBe(false)
    mockFetch({ choice: 'yes', choice_index: 0, probabilities: [.9, 10], options: ['yes', 'no'] })
    expect(await requestLocalDecision(jev, { state: {}, question: 'test', options: ['yes', 'no'] })).toBeNull()
  })
  it('[U99944] never forwards opponent data, ids or coordinates and declines unsupported scopes', () => {
    const summary = buildOwnEconomySummary(own, units)
    expect(summary.credits).toBe(123)
    expect(summary.generatedPower).toBe(100)
    expect(summary.consumedPower).toBe(150)
    const older = { ...own }
    delete older.playerTotalPowerProduction
    expect(buildOwnEconomySummary(older, units).generatedPower).toBe(100)
    expect(summary.buildings.oreRefinery).toBe(0)
    expect(summary.serviceUnits).toMatchObject({ harvester: 1, ambulance: 0 })
    expect(JSON.stringify(summary)).not.toMatch(/player|hidden|"x"|"id"/)
    expect(buildOwnEconomySummary({ ...own, replayMode: true }, units)).toBeNull()
  })
  it('[U99945] local commentary separately picks factual topic; model free text and unknown decisions are never used', async() => {
    const summary = buildOwnEconomySummary(own, units)
    const endpoint = { ...openai, model: 'qwen-local' }
    expect(configuredLocalCommentary({ commentary: { source: 'local', localEndpoint: endpoint } })).toEqual(endpoint)
    expect(configuredLocalCommentary({ commentary: { source: 'pool', localEndpoint: endpoint } })).toBeNull()
    mockFetch({ choices: [{ message: { content: 'power' } }] })
    expect(await requestOwnEconomyCommentary(endpoint, summary)).toBe('Your power supply is 100 MW, with 150 MW in use.')
    mockFetch({ choices: [{ message: { content: 'other text' } }] })
    expect(await requestOwnEconomyCommentary(endpoint, summary)).toBe('')
    expect(await previewOrdinaryEconomyDecision(endpoint, endpoint.model, summary)).toBeNull()
  })
  it('[U99946] shows transport refusal without proxy/fallback or response body disclosure', async() => {
    vi.stubGlobal('fetch', vi.fn(async() => new Response('private error body', { status: 403 })))
    await expect(discoverLocalModels(openai)).rejects.toThrow('Endpoint returned HTTP 403.')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('dedicated gateway contract', () => {
  it('[U99947] gateway endpoint is exact, token is memory-only and absent key blocks access', async() => {
    const { discoverGatewayModels, setGatewaySessionKey, hasGatewaySessionKey } = await import('../../src/ai/localModelEndpoint.js')
    const endpoint = { provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8027' }
    expect(normalizeLocalEndpoint(endpoint.provider, 'https://example.com/v1')).toBeNull()
    expect(normalizeLocalEndpoint(endpoint.provider, 'http://127.0.0.1:8028')).toBeNull()
    setGatewaySessionKey('')
    mockFetch({})
    await expect(discoverGatewayModels(endpoint)).rejects.toThrow('session key')
    expect(fetch).not.toHaveBeenCalled()
    expect(setGatewaySessionKey('bad')).toBe(false)
    expect(hasGatewaySessionKey()).toBe(false)
    expect(setGatewaySessionKey('a'.repeat(64))).toBe(true)
    mockFetch({ status: 'ok', models: { qwen: { id: 'Qwen fixture', available: true }, jev: { id: 'JEV fixture', available: false } } })
    expect(await discoverGatewayModels(endpoint)).toEqual([
      { key: 'qwen', id: 'Qwen fixture', available: true, capabilities: ['economy', 'commentary'] },
      { key: 'jev', id: 'JEV fixture', available: false, capabilities: ['economy'] },
      { key: 'pups', id: 'LoyalAI/Pack-of-Pups-PTQ1_S', available: false, capabilities: ['commentary'] }
    ])
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer ' + 'a'.repeat(64))
    setGatewaySessionKey('')
  })
  it('[U99948] only sends structured own economy categories, and renders local factual commentary from safe topic', async() => {
    const { setGatewaySessionKey } = await import('../../src/ai/localModelEndpoint.js')
    const endpoint = { provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8027', model: 'qwen' }
    setGatewaySessionKey('b'.repeat(64))
    const summary = buildOwnEconomySummary(own, units)
    mockFetch({ model: 'Qwen fixture', choice: 'review power supply' })
    expect(await previewOrdinaryEconomyDecision(endpoint, 'qwen', summary)).toBe('review power supply')
    const request = JSON.parse(fetch.mock.calls[0][1].body)
    expect(request).toMatchObject({ model: 'qwen', options: ['review power supply', 'review ore income', 'review service fleet', 'no change'] })
    expect(request.state).toMatchObject({ credits: 123, units: { harvesters: 1, ambulances: 0, tankers: 0 } })
    expect(request).not.toHaveProperty('messages')
    mockFetch({ topic: 'power', text: 'bogus external text', model: 'Qwen fixture' })
    expect(await requestOwnEconomyCommentary(endpoint, summary)).toBe('Your power supply is 100 MW, with 150 MW in use.')
    mockFetch({ topic: 'unknown', text: 'bogus external text' })
    expect(await requestOwnEconomyCommentary(endpoint, summary)).toBe('')
    setGatewaySessionKey('')
  })
})

describe('fixed gateway browser local-network permission', () => {
  it('[U99890] declares loopback address space only on exact gateway requests', async() => {
    const { discoverGatewayModels, setGatewaySessionKey } = await import('../../src/ai/localModelEndpoint.js')
    setGatewaySessionKey('a'.repeat(64))
    try {
      mockFetch({ status: 'ok', models: {} })
      await discoverGatewayModels({ provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8027/v1' })
      expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:8027/health', expect.objectContaining({
        targetAddressSpace: 'loopback', credentials: 'omit', redirect: 'error'
      }))
      mockFetch({ data: [] })
      await discoverLocalModels(openai)
      expect(fetch.mock.calls[0][1]).not.toHaveProperty('targetAddressSpace')
      await expect(discoverGatewayModels({ provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8028' })).rejects.toThrow('Invalid gateway')
      expect(fetch).toHaveBeenCalledTimes(1)
    } finally { setGatewaySessionKey('') }
  })
  it('[U99893] queries permission read-only and distinguishes unsupported browsers from refusal', async() => {
    const query = vi.fn()
    vi.stubGlobal('navigator', { permissions: { query } })
    for (const state of ['granted', 'denied', 'prompt']) {
      query.mockResolvedValueOnce({ state })
      expect(await getGatewayNetworkPermission()).toBe(state)
    }
    query.mockRejectedValueOnce(new TypeError('Unsupported descriptor')).mockResolvedValueOnce({ state: 'prompt' })
    expect(await getGatewayNetworkPermission()).toBe('prompt')
    query.mockRejectedValueOnce(new TypeError('Unsupported descriptor')).mockRejectedValueOnce(new TypeError('Unsupported descriptor'))
    expect(await getGatewayNetworkPermission()).toBe('unsupported')
    vi.stubGlobal('navigator', {})
    expect(await getGatewayNetworkPermission()).toBe('unsupported')
    expect(query.mock.calls.map(([descriptor]) => descriptor.name)).toEqual([
      'loopback-network', 'loopback-network', 'loopback-network', 'loopback-network',
      'local-network-access', 'loopback-network', 'local-network-access'
    ])
  })
})

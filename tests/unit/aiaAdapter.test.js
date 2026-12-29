import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { resolveAiaModelConfig, createAiaLocalModelAdapter, requestAiaModelTurn, registerAiaGatewayTransport, getAiaGatewayTransport, resolveAiaAdapter, AIA_ADAPTER_ERROR } from '../../src/aia/aiaAdapter.js'
import { updateAiaSettings, resetAiaSettingsCache } from '../../src/aia/aiaSettings.js'
import { setGatewaySessionKey } from '../../src/ai/localModelEndpoint.js'

describe('AIA finite private gateway adapter', () => {
  beforeEach(() => {
    resetAiaSettingsCache()
    registerAiaGatewayTransport(null)
    setGatewaySessionKey('a'.repeat(64))
  })
  afterEach(() => { setGatewaySessionKey(''); vi.unstubAllGlobals() })
  const select = model => updateAiaSettings({ modelKey: 'cfb-gateway:' + model })
  const context = { money: 1000, power: { production: 100, consumption: 150 }, buildings: { powerPlant: 1 }, units: { harvester: 1 } }
  it('[U11417] refuses nonexistent and public model references', () => {
    updateAiaSettings({ modelKey: '' })
    expect(resolveAiaModelConfig()).toMatchObject({ available: false, reason: 'no-model-key' })
    updateAiaSettings({ modelKey: 'ollama:not-configured' })
    expect(resolveAiaModelConfig()).toMatchObject({ available: false, reason: 'model-not-in-pool' })
    updateAiaSettings({ modelKey: 'openai:gpt-4o' })
    expect(resolveAiaModelConfig()).toMatchObject({ available: false, reason: 'model-not-in-pool' })
  })
  it('[U11418] resolves exact gateway model without revealing secrets', () => {
    select('qwen')
    expect(resolveAiaModelConfig()).toMatchObject({ available: true, model: 'qwen', provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8027' })
    expect(JSON.stringify(resolveAiaModelConfig())).not.toContain('a'.repeat(64))
    setGatewaySessionKey('')
    expect(resolveAiaModelConfig()).toMatchObject({ available: false, reason: 'gateway-key-missing' })
  })
  it('[U11419] uses only structured ordinary review and maps a finite result to local suggestions', async() => {
    select('qwen')
    vi.stubGlobal('fetch', vi.fn(async() => Response.json({ choice: 'review ore income', model: 'Qwen fixture' })))
    const turn = await requestAiaModelTurn(createAiaLocalModelAdapter(), { context })
    expect(turn).toEqual({ topics: ['economy'], actions: ['queue-ore-refinery'], emphasis: 'neutral' })
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('http://127.0.0.1:8027/v1/cfb/economy')
    const body = JSON.parse(options.body)
    expect(body).toMatchObject({ model: 'qwen', state: { credits: 1000, generatedPower: 100, consumedPower: 150 } })
    expect(body).not.toHaveProperty('messages')
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error' })
  })
  it('[U11420] rejects unavailable and unknown finite gateway replies without fallback', async() => {
    select('jev')
    const adapter = createAiaLocalModelAdapter()
    vi.stubGlobal('fetch', vi.fn(async() => new Response('', { status: 503 })))
    await expect(requestAiaModelTurn(adapter, { context })).rejects.toMatchObject({ code: AIA_ADAPTER_ERROR.TRANSPORT })
    vi.stubGlobal('fetch', vi.fn(async() => Response.json({ choice: 'unknown' })))
    await expect(requestAiaModelTurn(adapter, { context })).rejects.toMatchObject({ code: AIA_ADAPTER_ERROR.INVALID_RESPONSE })
  })
  it('[U11421] refuses to request without model and memory-only key', async() => {
    select('qwen'); setGatewaySessionKey('')
    await expect(requestAiaModelTurn(createAiaLocalModelAdapter(), { context })).rejects.toMatchObject({ code: AIA_ADAPTER_ERROR.UNAVAILABLE })
  })
  it('[U11422] validates test transport output against finite catalog', async() => {
    const gateway = {
      id: 'test-gateway', describe: () => ({ available: true }),
      request: async() => '{"topics":["services","unknown"],"actions":["open-settings","unknown"],"emphasis":"caution"}'
    }
    expect(registerAiaGatewayTransport(gateway)).toBe(true)
    expect(getAiaGatewayTransport()).toBe(gateway)
    expect(await requestAiaModelTurn(resolveAiaAdapter(), { context })).toEqual({ topics: ['services'], actions: ['open-settings'], emphasis: 'caution' })
  })
  it('[U11423] Pack narration is finite topic only, never raw model text or prompts', async() => {
    select('pups')
    vi.stubGlobal('fetch', vi.fn(async() => Response.json({ topic: 'power', text: 'not rendered', model: 'LoyalAI/Pack-of-Pups-PTQ1_S' })))
    const turn = await requestAiaModelTurn(createAiaLocalModelAdapter(), { context: { ...context, partyId: 'player1', queue: { opaque: 'forbidden' } } })
    expect(turn).toEqual({ topics: ['power'], actions: [], emphasis: 'neutral' })
    const body = JSON.parse(fetch.mock.calls[0][1].body)
    expect(body.model).toBe('pups')
    expect(JSON.stringify(body)).not.toMatch(/player1|forbidden|messages/)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildFourOwnerFixture, runFourOwnerModelCheck } from '../../src/ai/fourOwnerModelCheck.js'
import { discoverGatewayModels, requestGatewayEconomy, setGatewaySessionKey, toGatewayState, testLocalModel } from '../../src/ai/localModelEndpoint.js'
import { configuredLocalCommentary, requestOwnEconomyCommentary } from '../../src/ai/localEconomyModel.js'

const endpoint = { provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8027' }
const pupsId = 'LoyalAI/Pack-of-Pups-PTQ1_S'
const health = (pups = true, jev = true) => ({
  status: 'ok',
  models: {
    qwen: { id: 'Qwen fixture', available: false, capabilities: ['economy', 'commentary'] },
    jev: { id: 'JEV fixture', available: jev, capabilities: ['economy'] },
    pups: { id: pupsId, available: pups, capabilities: ['economy', 'commentary'] }
  }
})
afterEach(() => {
  setGatewaySessionKey('')
  vi.unstubAllGlobals()
})

describe('neutral four-owner model check', () => {
  it('[U99954] creates four separate aggregate contexts from shared ordinary fixture without other-owner leakage', () => {
    const contexts = buildFourOwnerFixture()
    expect(contexts.map(item => item.owner)).toEqual(['player1', 'player2', 'player3', 'player4'])
    expect(contexts[0].summary).toMatchObject({ credits: 500, generatedPower: 100, consumedPower: 150,
      buildings: { powerPlant: 1, oreRefinery: 1, hospital: 0 }, serviceUnits: { harvester: 1, ambulance: 0, tankerTruck: 0 } })
    expect(contexts[1].summary).toMatchObject({ credits: 1200, buildings: { powerPlant: 1, oreRefinery: 0, hospital: 1 },
      serviceUnits: { harvester: 0, ambulance: 2, tankerTruck: 0 } })
    expect(contexts[2].summary).toMatchObject({ credits: 2900, buildings: { oreRefinery: 2 }, serviceUnits: { harvester: 2, tankerTruck: 1 } })
    expect(contexts[3].summary).toMatchObject({ credits: 750, buildings: { gasStation: 1, vehicleWorkshop: 1, powerPlant: 0 },
      serviceUnits: { harvester: 0, ambulance: 1, tankerTruck: 2 } })
    expect(contexts.every(item => !JSON.stringify(item.summary).match(/"owner"|"player|"id"|"x"|"y"/))).toBe(true)
  })
  it('[U99959] gateway projection strips untrusted extra fields and rejects invalid numeric state', () => {
    const summary = buildFourOwnerFixture()[0].summary
    const projected = toGatewayState({ ...summary, unrelated: 'forbidden', buildings: { ...summary.buildings, unrelated: 'forbidden' } })
    expect(JSON.stringify(projected)).not.toContain('forbidden')
    expect(() => toGatewayState({ ...summary, credits: 'invalid' })).toThrow('Invalid ordinary economy aggregate')
  })
  it('[U99955] does not select unqualified or wrong-identity Pack, and never enables Pack economy', async() => {
    setGatewaySessionKey('a'.repeat(64))
    const invalid = health()
    invalid.models.pups.id = 'Unexpected model'
    vi.stubGlobal('fetch', vi.fn(async() => Response.json(invalid)))
    expect((await discoverGatewayModels(endpoint)).find(model => model.key === 'pups')).toEqual({
      key: 'pups', id: pupsId, available: false, capabilities: ['commentary']
    })
    await expect(testLocalModel(endpoint, 'pups', undefined, 'commentary')).rejects.toThrow('offline or unqualified')
    const summary = buildFourOwnerFixture()[0].summary
    await expect(requestGatewayEconomy(endpoint, 'pups', summary, ['review power supply', 'no change'])).rejects.toThrow('Invalid gateway economy')
  })
  it('[U99956] sends no model calls if either model is stopped, even when another is healthy', async() => {
    setGatewaySessionKey('b'.repeat(64))
    vi.stubGlobal('fetch', vi.fn(async() => Response.json(health(false, true))))
    const result = await runFourOwnerModelCheck(endpoint)
    expect(result).toMatchObject({ status: 'unavailable', jevAvailable: true, pupsAvailable: false })
    expect(result.rows).toHaveLength(4)
    expect(result.rows.every(row => row.decision.status === 'unavailable' && row.narration.status === 'unavailable')).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('[U99957] sends eight concurrent independent bounded requests, renders only verified own facts, and never uses raw model text', async() => {
    setGatewaySessionKey('c'.repeat(64))
    const calls = []
    const pending = []
    vi.stubGlobal('fetch', vi.fn((url, options) => {
      if (url.endsWith('/health')) return Promise.resolve(Response.json(health()))
      const body = JSON.parse(options.body)
      calls.push({ url, body })
      return new Promise(resolve => pending.push(() => resolve(Response.json(url.endsWith('/economy')
        ? { choice: 'review power supply', model: 'JEV fixture' }
        : { topic: 'credits', text: 'untrusted model wording', model: pupsId }))))
    }))
    const resultPromise = runFourOwnerModelCheck(endpoint)
    await vi.waitFor(() => expect(calls).toHaveLength(8))
    // All eight requests were started before any result is resolved.
    expect(calls.filter(call => call.body.model === 'jev')).toHaveLength(4)
    expect(calls.filter(call => call.body.model === 'pups')).toHaveLength(4)
    for (const model of ['jev', 'pups']) {
      const byModel = calls.filter(call => call.body.model === model)
      expect(byModel.map(call => call.body.state.credits)).toEqual([500, 1200, 2900, 750])
      expect(byModel.every(call => !JSON.stringify(call.body.state).match(/"owner"|"player|"id"|"x"|"y"/))).toBe(true)
    }
    expect(calls.every(call => !Object.hasOwn(call.body, 'messages') && !Object.hasOwn(call.body, 'actions'))).toBe(true)
    pending.reverse().forEach(resolve => resolve())
    const result = await resultPromise
    expect(result.status).toBe('complete')
    expect(result.rows.map(row => row.narration.result)).toEqual([500, 1200, 2900, 750].map(value => `Your balance is ${value} credits.`))
    expect(result.rows.every(row => row.decision.result === 'review power supply')).toBe(true)
  })
  it('[U99958] reports partial busy/dead routes without fallback, and preserves independent Pack narrator selection', async() => {
    setGatewaySessionKey('d'.repeat(64))
    vi.stubGlobal('fetch', vi.fn(async(url, options) => {
      if (url.endsWith('/health')) return Response.json(health())
      const body = JSON.parse(options.body)
      if (body.state.credits === 1200 && body.model === 'jev') return new Response('', { status: 429 })
      if (body.state.credits === 750 && body.model === 'pups') return new Response('', { status: 503 })
      return Response.json(body.model === 'jev' ? { choice: 'no change' } : { topic: 'services', model: pupsId })
    }))
    const result = await runFourOwnerModelCheck(endpoint)
    expect(result.status).toBe('partial')
    expect(result.rows[1].decision.status).toBe('unavailable')
    expect(result.rows[3].narration.status).toBe('unavailable')
    expect(fetch).toHaveBeenCalledTimes(9)
    const configured = configuredLocalCommentary({ commentary: { source: 'local', localEndpoint: { ...endpoint, model: 'pups' } } })
    expect(configured?.model).toBe('pups')
    const summary = buildFourOwnerFixture()[0].summary
    expect(await requestOwnEconomyCommentary(configured, summary)).toBe('Your ordinary service fleet has 1 vehicles.')
    vi.stubGlobal('fetch', vi.fn(async() => Response.json({ topic: 'power', model: 'Qwen fixture' })))
    await expect(requestOwnEconomyCommentary(configured, summary)).rejects.toThrow('identity was not confirmed')
  })
})

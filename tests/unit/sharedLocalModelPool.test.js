import { beforeEach, afterEach, expect, it } from 'vitest'
import '../setup.js'
import { addLocalPoolModel, getJevSettings, listConfiguredJevEconomicModels, resolveLocalPoolModel, updateJevSettings } from '../../src/ai/jevSettings.js'
import { setGatewaySessionKey } from '../../src/ai/localModelEndpoint.js'
import { configuredLocalCommentary } from '../../src/ai/localEconomyModel.js'
import { draftProvider } from '../../src/automation/economyDraft.js'
import { resolveAiaModelConfig } from '../../src/aia/aiaAdapter.js'

const gateway = { provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8027' }
const local = { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:8011' }

beforeEach(() => {
  updateJevSettings({ endpoint: { ...local, model: 'legacy' }, economicModelPool: [], pilotModelKey: null, draftModelKey: '' })
  setGatewaySessionKey('a'.repeat(64))
})
afterEach(() => setGatewaySessionKey(''))

it('[U99892] binds each model to its saved private endpoint even when names repeat or the editor changes', () => {
  const first = addLocalPoolModel({ ...local, apiKey: 'must-not-persist' }, 'qwen', 'First')
  const second = addLocalPoolModel({ ...local, baseUrl: 'http://127.0.0.1:8012' }, 'qwen', 'Second')
  expect(first).not.toBe(second)
  updateJevSettings({ endpoint: { ...local, baseUrl: 'http://127.0.0.1:8030' }, draftModelKey: second })
  expect(resolveLocalPoolModel(first, 'economy')).toMatchObject({ baseUrl: local.baseUrl + '/v1', model: 'qwen' })
  expect(draftProvider()).toEqual({ provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:8012/v1', model: 'qwen' })
  expect(JSON.stringify(getJevSettings())).not.toContain('must-not-persist')
  expect(addLocalPoolModel({ ...local, baseUrl: 'https://example.com' }, 'qwen')).toBeNull()
})

it('[U99899] exposes only actual gateway capabilities for pool model roles', () => {
  const qwen = addLocalPoolModel(gateway, 'qwen')
  const jev = addLocalPoolModel(gateway, 'jev')
  const pups = addLocalPoolModel(gateway, 'pups')
  expect(listConfiguredJevEconomicModels().map(item => item.capabilities)).toEqual([
    ['economy', 'commentary', 'aia'], ['economy', 'aia'], ['commentary', 'aia']
  ])
  expect(resolveLocalPoolModel(jev, 'commentary')).toBeNull()
  expect(resolveLocalPoolModel(pups, 'economy')).toBeNull()
  expect(resolveLocalPoolModel(qwen, 'draft')).toBeNull()
  expect(addLocalPoolModel(gateway, 'unknown')).toBeNull()
})

it('[U99888] resolves pool roles without manual fallback and rejects removed models', () => {
  const qwen = addLocalPoolModel(gateway, 'qwen', 'Qwen pool')
  const commentary = { commentary: { source: 'local', localPoolModelKey: qwen, localEndpoint: { ...local, model: 'fallback' } } }
  const aia = { modelKey: qwen, modelFromPool: true }
  expect(configuredLocalCommentary(commentary)).toMatchObject({ ...gateway, model: 'qwen' })
  expect(resolveAiaModelConfig(aia)).toMatchObject({ available: true, model: 'qwen', label: 'Qwen pool' })
  setGatewaySessionKey('')
  expect(configuredLocalCommentary(commentary)).toBeNull()
  expect(resolveAiaModelConfig(aia)).toMatchObject({ available: false, reason: 'gateway-key-missing' })
  setGatewaySessionKey('a'.repeat(64))
  updateJevSettings({ economicModelPool: [] })
  expect(configuredLocalCommentary(commentary)).toBeNull()
  expect(resolveAiaModelConfig(aia)).toMatchObject({ available: false, reason: 'model-not-in-pool' })
})

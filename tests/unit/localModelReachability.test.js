import { afterEach, expect, it, vi } from 'vitest'
import { checkLocalModelReachability, setGatewaySessionKey } from '../../src/ai/localModelEndpoint.js'

const gateway = { provider: 'cfb-gateway', baseUrl: 'http://127.0.0.1:8027' }
afterEach(() => { setGatewaySessionKey(''); vi.unstubAllGlobals() })

it('[U99897] checks advertised gateway availability and capability without any inference', async() => {
  setGatewaySessionKey('c'.repeat(64))
  const mock = vi.fn(async() => Response.json({ status: 'ok', models: {
    qwen: { id: 'Qwen fixture', available: true }, jev: { id: 'JEV fixture', available: false }
  } }))
  vi.stubGlobal('fetch', mock)
  expect(await checkLocalModelReachability(gateway, 'qwen', undefined, 'commentary')).toBe('available')
  expect(await checkLocalModelReachability(gateway, 'jev')).toBe('offline')
  expect(await checkLocalModelReachability(gateway, 'jev', undefined, 'commentary')).toBe('unlisted')
  expect(mock.mock.calls.every(([url, opts]) => url === 'http://127.0.0.1:8027/health' && !opts.body && opts.credentials === 'omit')).toBe(true)
})

it('[U99898] distinguishes unlisted models and unverified typed identities, refusing invalid endpoints', async() => {
  const mock = vi.fn(async url => Response.json(url.endsWith('/decide/info') ? { temperatures: { choice: 1 } } : { data: [{ id: 'known' }] }))
  vi.stubGlobal('fetch', mock)
  const endpoint = { provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:8011' }
  expect(await checkLocalModelReachability(endpoint, 'known')).toBe('available')
  expect(await checkLocalModelReachability(endpoint, 'unknown')).toBe('unlisted')
  expect(await checkLocalModelReachability({ provider: 'jev-decision', baseUrl: 'http://127.0.0.1:8021' }, 'unknown')).toBe('identity-unverified')
  await expect(checkLocalModelReachability({ ...endpoint, baseUrl: 'https://example.com' }, 'known')).rejects.toThrow('Invalid local endpoint')
  expect(mock).toHaveBeenCalledTimes(3)
})

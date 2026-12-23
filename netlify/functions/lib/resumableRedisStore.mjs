import { readStorageKeyPrefix } from '../../../src/network/storageKeyPrefix.js'

// Netlify Blobs 10.4.2 does not forward the conditional-write options to the
// request client. Do not use it as an authorization store. These operations
// atomically fence each write and expire the entire session record in Redis.
export const RESUME_CAS_LUA = `
local current = redis.call("HGET", KEYS[1], "revision")
local mode = ARGV[1]
if mode == "create" then
  if redis.call("EXISTS", KEYS[1]) ~= 0 then return {0} end
elseif mode == "update" then
  if current == false or current ~= ARGV[2] then return {0} end
else
  return {0}
end
local expiry = tonumber(ARGV[4])
local clock = redis.call("TIME")
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
if not expiry or expiry <= now then return {0} end
local next = tostring((tonumber(current) or 0) + 1)
redis.call("HSET", KEYS[1], "revision", next, "data", ARGV[3])
redis.call("PEXPIREAT", KEYS[1], expiry)
return {1, next}
`.trim()

export const RESUME_CREATE_RATE_LUA = `
local count = redis.call("INCR", KEYS[1])
if count == 1 or redis.call("TTL", KEYS[1]) < 0 then redis.call("EXPIRE", KEYS[1], 3600) end
if count > 100 then return 0 end
return 1
`.trim()

const validKey = /^resume:v1:[a-f0-9]{48}$/
export function createResumeRedisStore({ url, token, keyPrefix = '', fetchImpl = globalThis.fetch } = {}) {
  try { if (new URL(url).protocol !== 'https:' || !token || typeof fetchImpl !== 'function') return null } catch { return null }
  const prefix = readStorageKeyPrefix({ REDIS_KEY_PREFIX: keyPrefix })
  async function redis(command) {
    const response = await fetchImpl(url, { method: 'POST', redirect: 'error', cache: 'no-store', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(command) })
    if (!response.ok) throw new Error('Atomic session storage unavailable')
    const body = await response.json()
    if (!body || body.error || !Object.hasOwn(body, 'result')) throw new Error('Atomic session storage unavailable')
    return body.result
  }
  function namespaced(key) {
    if (typeof key !== 'string' || !validKey.test(key)) throw new Error('Invalid atomic session storage key')
    return `${prefix}cfb:${key}`
  }
  return {
    async allowCreate() { return await redis(['EVAL', RESUME_CREATE_RATE_LUA, '1', `${prefix}cfb:resume:v1:creation-quota`]) === 1 },
    async getWithMetadata(key) {
      const result = await redis(['HMGET', namespaced(key), 'revision', 'data'])
      if (!Array.isArray(result) || result.length !== 2) throw new Error('Invalid atomic storage response')
      if (result[0] == null && result[1] == null) return null
      const revision = String(result[0])
      if (!/^\d+$/.test(revision) || typeof result[1] !== 'string') throw new Error('Invalid atomic session record')
      return { data: JSON.parse(result[1]), etag: revision }
    },
    async setJSON(key, data, options = {}) {
      const create = options.onlyIfNew === true
      const update = typeof options.onlyIfMatch === 'string' && /^\d+$/.test(options.onlyIfMatch)
      if (create === update || !Number.isSafeInteger(data?.expiresAt)) throw new Error('Atomic session write requires one fence')
      const result = await redis(['EVAL', RESUME_CAS_LUA, '1', namespaced(key), create ? 'create' : 'update', update ? options.onlyIfMatch : '', JSON.stringify(data), String(data.expiresAt)])
      if (!Array.isArray(result)) throw new Error('Invalid atomic storage response')
      if (result[0] === 0) return { modified: false }
      if (result[0] !== 1 || !/^\d+$/.test(String(result[1]))) throw new Error('Invalid atomic storage response')
      return { modified: true, etag: String(result[1]) }
    }
  }
}

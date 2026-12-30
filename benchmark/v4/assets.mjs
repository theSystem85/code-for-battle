/* global Buffer */
/**
 * Broker request contract and bounded content-addressed receipts (protocol 4).
 * Caps and rules match the frozen protocol 3 contract in ../v3/assets.py so
 * track B asset work remains directly comparable across protocol versions.
 */
import { createHash } from 'node:crypto'

export const COST = { image: 2, video: 4, sfx: 1, voice: 1 }
export const FORMATS = { image: ['webp', 0, 0], video: ['webm', 1, 6], sfx: ['wav', 1, 10], voice: ['wav', 1, 10] }
export const MAX_MEDIA = 8 * 1024 * 1024
export const MAX_JOBS = 16

export class AssetError extends Error {
  constructor(reason) {
    super(`assets: ${reason}`)
    this.name = 'AssetError'
  }
}

export function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

/** Canonical JSON equal to Python json.dumps(sort_keys=True, separators=(',',':'), ensure_ascii=False). */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`
}

/** Validate a list of broker asset requests against prior accepted requests. */
export function validate(requests, prior) {
  if (!Array.isArray(requests) || requests.length + prior.length > MAX_JOBS) throw new AssetError('request count bounds')
  const ids = new Set(prior.map(x => x.id))
  const files = new Set(prior.map(x => x.file))
  for (const r of requests) {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) throw new AssetError('request not an object')
    const keys = Object.keys(r)
    if (keys.length !== 5 || !['id', 'file', 'kind', 'prompt', 'seconds'].every(k => keys.includes(k))) {
      throw new AssetError('request keys')
    }
    const fmt = FORMATS[r.kind]
    if (!fmt) throw new AssetError(`unknown kind ${r.kind}`)
    const [ext, low, high] = fmt
    if (typeof r.id !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(r.id) || ids.has(r.id)
        || typeof r.file !== 'string' || !new RegExp(`^assets/[a-z][a-z0-9_-]{0,39}\\.${ext}$`).test(r.file) || files.has(r.file)
        || typeof r.seconds !== 'number' || !Number.isInteger(r.seconds) || r.seconds < low || r.seconds > high
        || typeof r.prompt !== 'string' || !r.prompt.trim() || r.prompt.length < 8 || r.prompt.length > 600) {
      throw new AssetError('request fields')
    }
    ids.add(r.id)
    files.add(r.file)
  }
}

/** One modality resident at a time. Stable ordering within each group. */
export function batches(jobs, units) {
  const groups = []
  for (const kind of Object.keys(COST)) {
    const group = jobs.filter(r => r.kind === kind)
    const size = Math.floor(units / COST[kind])
    for (let i = 0; i < group.length; i += size) groups.push(group.slice(i, i + size))
  }
  return groups
}

/**
 * Validate one broker batch response and return [{ meta, data }].
 * Any malformed receipt rejects the entire batch.
 */
export function receipt(batch, response, mock) {
  if (response === null || typeof response !== 'object' || !Array.isArray(response.items)) throw new AssetError('response items')
  const items = response.items
  if (items.length !== batch.length) throw new AssetError('item count')
  const outputs = []
  batch.forEach((job, i) => {
    const item = items[i]
    if (item === null || typeof item !== 'object' || Array.isArray(item)) throw new AssetError('item not an object')
    let data
    try {
      data = Buffer.from(String(item.base64), 'base64')
      // Strict base64: re-encoding must round-trip.
      if (data.toString('base64') !== String(item.base64)) throw new Error()
    } catch {
      throw new AssetError('item base64')
    }
    const digest = sha256(data)
    if (item.id !== job.id || item.sha256 !== digest || data.length === 0 || data.length > MAX_MEDIA
        || item.original !== true || item.approved !== true
        || ['provider', 'model', 'generation'].some(k => typeof item[k] !== 'string' || !/^[a-zA-Z0-9._:/-]{1,120}$/.test(item[k]))) {
      throw new AssetError('item fields')
    }
    const meta = { id: item.id, provider: item.provider, model: item.model, generation: item.generation,
      sha256: digest, original: item.original, approved: item.approved }
    meta.file = job.file
    meta.kind = job.kind
    meta.bytes = data.length
    meta.mock = mock
    meta.source = 'broker'
    meta.prompt_sha256 = sha256(Buffer.from(job.prompt, 'utf8'))
    outputs.push({ meta, data })
  })
  return outputs
}

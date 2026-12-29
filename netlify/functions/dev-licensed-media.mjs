import { getStore } from '@netlify/blobs'
import { createHash } from 'node:crypto'
import { LICENSED_DEV_MEDIA, LICENSED_PERK_MEDIA, LICENSED_MEDIA_HOST, LICENSED_MEDIA_REGION, LICENSED_MEDIA_STORE, LICENSED_MEDIA_ENDPOINT, licensedMediaObjectKey } from '../../src/audio/licensedDevMedia.js'

const notFound = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })

function byteRange(header, length) {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return false
  if (!match[1]) {
    const suffix = Number(match[2])
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false
    return { start: Math.max(length - suffix, 0), end: length - 1 }
  }
  const start = Number(match[1])
  const end = match[2] ? Number(match[2]) : length - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= length || end < start) return false
  return { start, end: Math.min(end, length - 1) }
}

export function createLicensedMediaHandler({ openStore, enabled = () => false, perkEnabled = () => false, manifest = LICENSED_DEV_MEDIA }) {
  return async(request, context) => {
    // All non-Dev deploy contexts, direct navigation, foreign-origin requests,
    // unexpected methods and arbitrary asset names fail before any storage read.
    const url = new URL(request.url)
    if (!enabled() || context?.deploy?.context !== 'branch-deploy' || context?.site?.name !== 'code-for-battle' || url.hostname !== LICENSED_MEDIA_HOST ||
        url.pathname !== LICENSED_MEDIA_ENDPOINT || url.protocol !== 'https:' ||
        !['GET', 'HEAD'].includes(request.method) ||
        request.headers.get('Sec-Fetch-Site') !== 'same-origin' ||
        !['audio', 'empty'].includes(request.headers.get('Sec-Fetch-Dest'))) return notFound()
    if ([...url.searchParams.keys()].length !== 1) return notFound()
    const name = url.searchParams.get('asset')
    const available = perkEnabled() ? { ...manifest, ...LICENSED_PERK_MEDIA } : manifest
    const key = licensedMediaObjectKey(name, available)
    if (!key) return notFound()
    const asset = available[name]
    const range = byteRange(request.headers.get('Range'), asset.bytes)
    const headers = new Headers({
      'Content-Type': name.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg',
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      // Only local player caching; do not make a shared CDN/download asset.
      'Cache-Control': 'private, max-age=3600',
      'Netlify-CDN-Cache-Control': 'no-store',
      Vary: 'Sec-Fetch-Site, Sec-Fetch-Dest, Range'
    })
    if (range === false) {
      headers.set('Content-Range', `bytes */${asset.bytes}`)
      return new Response(null, { status: 416, headers })
    }
    try {
      const store = openStore()
      const entry = request.method === 'HEAD' ? await store.getMetadata(key) : await store.getWithMetadata(key, { type: 'arrayBuffer' })
      if (!entry) return notFound()
      const data = request.method === 'GET' ? entry.data : null
      // CLI-seeded blobs do not carry metadata. Verify their immutable content
      // against the manifest before sending any bytes, including range replies.
      if (request.method === 'GET' && (!data || data.byteLength !== asset.bytes ||
          createHash('sha256').update(Buffer.from(data)).digest('hex') !== asset.sha256)) return notFound()
      const start = range?.start ?? 0
      const end = range?.end ?? asset.bytes - 1
      headers.set('Content-Length', String(end - start + 1))
      if (range) headers.set('Content-Range', `bytes ${start}-${end}/${asset.bytes}`)
      return new Response(data?.slice(start, end + 1) ?? null, { status: range ? 206 : 200, headers })
    } catch {
      return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    }
  }
}

export default createLicensedMediaHandler({
  openStore: () => getStore({ name: LICENSED_MEDIA_STORE, region: LICENSED_MEDIA_REGION, consistency: 'strong' }),
  perkEnabled: () => {
    try { return Netlify.env.get('CFB_DEV_LICENSED_PERK_READY') === '1' } catch { return false }
  },
  enabled: () => {
    try { return Netlify.env.get('CFB_DEV_LICENSED_MEDIA_READY') === '1' } catch { return false }
  }
})

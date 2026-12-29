import { Buffer } from 'node:buffer'

import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createLicensedMediaHandler } from '../../netlify/functions/dev-licensed-media.mjs'
import { isLicensedMediaBuild, LICENSED_DEV_MEDIA, LICENSED_PERK_MEDIA, LICENSED_MEDIA_HOST, LICENSED_MEDIA_ENDPOINT,
  LICENSED_DEV_TRACKS, getLicensedDevTracks, licensedMediaObjectKey, resolveMusicPlaybackPath, resolveCataloguePlaybackPath } from '../../src/audio/licensedDevMedia.js'

const base = `https://${LICENSED_MEDIA_HOST}${LICENSED_MEDIA_ENDPOINT}?asset=music09.mp3`
const context = { deploy: { context: 'branch-deploy' }, site: { name: 'code-for-battle' } }
const data = new ArrayBuffer(4096)
const asset = { bytes: data.byteLength, sha256: createHash('sha256').update(Buffer.from(data)).digest('hex') }
const manifest = { 'music09.mp3': asset }
const mediaHeaders = { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'audio' }

function fixture(enabled = true) {
  const metadata = { bytes: asset.bytes, sha256: asset.sha256 }
  const store = { getMetadata: vi.fn(async() => ({ metadata })), getWithMetadata: vi.fn(async() => ({ metadata, data })) }
  const openStore = vi.fn(() => store)
  return { store, openStore, handle: createLicensedMediaHandler({ openStore, enabled: () => enabled, manifest }) }
}

describe('private Dev licensed media', () => {
  it('[U09350] requires explicit readiness and the exact Dev branch build; defaults off for Main', () => {
    expect(isLicensedMediaBuild({ CONTEXT: 'branch-deploy', BRANCH: 'dev', CFB_DEV_LICENSED_MEDIA_READY: '1' })).toBe(true)
    expect(isLicensedMediaBuild({ CONTEXT: 'branch-deploy', BRANCH: 'preview', CFB_DEV_LICENSED_MEDIA_READY: '1' })).toBe(false)
    expect(isLicensedMediaBuild({ CONTEXT: 'production', BRANCH: 'dev', CFB_DEV_LICENSED_MEDIA_READY: '1' })).toBe(false)
    expect(isLicensedMediaBuild({ CONTEXT: 'branch-deploy', BRANCH: 'dev' })).toBe(false)
    expect(LICENSED_DEV_TRACKS).toEqual([])
    expect(getLicensedDevTracks(true)).toEqual(Object.keys(LICENSED_DEV_MEDIA))
    expect(resolveMusicPlaybackPath('music01.mp3', true)).toBe('sound/music/music01.mp3')
    expect(resolveMusicPlaybackPath('music09.mp3', true)).toBe(`${LICENSED_MEDIA_ENDPOINT}?asset=music09.mp3`)
    expect(resolveCataloguePlaybackPath('sound/music/music14.mp3', true)).toBe(`${LICENSED_MEDIA_ENDPOINT}?asset=music14.mp3`)
    expect(licensedMediaObjectKey('../asset')).toBeNull()
  })

  it('[U99936] only allows perk WAV metadata after separate readiness and emits correct media type', async() => {
    const name = 'perkResearchLoop.wav'
    const url = base.replace('music09.mp3', name)
    const openStore = vi.fn(() => ({ getMetadata: async() => ({}) }))
    const disabled = createLicensedMediaHandler({ openStore, enabled: () => true })
    expect((await disabled(new Request(url, { method: 'HEAD', headers: mediaHeaders }), context)).status).toBe(404)
    expect(openStore).not.toHaveBeenCalled()
    const ready = createLicensedMediaHandler({ openStore, enabled: () => true, perkEnabled: () => true })
    const response = await ready(new Request(url, { method: 'HEAD', headers: mediaHeaders }), context)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('audio/wav')
    expect(response.headers.get('Content-Length')).toBe(String(LICENSED_PERK_MEDIA[name].bytes))
    expect(openStore).toHaveBeenCalledTimes(1)
  })
  it('[U09351] refuses other hosts, deployments, direct navigation, foreign requests and arbitrary keys without opening storage', async() => {
    const { handle, openStore } = fixture()
    for (const [url, headers, ctx, method] of [
      [base.replace(LICENSED_MEDIA_HOST, 'code-for-battle.netlify.app'), mediaHeaders, context, 'GET'],
      [base, mediaHeaders, { deploy: { context: 'production' } }, 'GET'],
      [base, { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'document' }, context, 'GET'],
      [base, { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'audio' }, context, 'GET'],
      [base, {}, context, 'GET'],
      [base.replace('music09.mp3', 'other.mp3'), mediaHeaders, context, 'GET'],
      [base + '&asset=music10.mp3', mediaHeaders, context, 'GET'],
      [base, mediaHeaders, context, 'POST']
    ]) expect((await handle(new Request(url, { method, headers }), ctx)).status).toBe(404)
    expect(openStore).not.toHaveBeenCalled()
    const off = fixture(false)
    expect((await off.handle(new Request(base, { headers: mediaHeaders }), context)).status).toBe(404)
    expect(off.openStore).not.toHaveBeenCalled()
  })

  it('[U09352] serves same-origin playback with correct single ranges and HEAD without downloading the object', async() => {
    const { handle, store } = fixture()
    const head = await handle(new Request(base, { method: 'HEAD', headers: mediaHeaders }), context)
    expect(head.status).toBe(200)
    expect(head.headers.get('Content-Length')).toBe(String(asset.bytes))
    expect(store.getWithMetadata).not.toHaveBeenCalled()
    const response = await handle(new Request(base, { headers: { ...mediaHeaders, Range: 'bytes=100-199' } }), context)
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Type')).toBe('audio/mpeg')
    expect(response.headers.get('Content-Range')).toBe(`bytes 100-199/${asset.bytes}`)
    expect(response.headers.get('Netlify-CDN-Cache-Control')).toBe('no-store')
    expect((await response.arrayBuffer()).byteLength).toBe(100)
    const suffix = await handle(new Request(base, { headers: { ...mediaHeaders, Range: 'bytes=-20' } }), context)
    expect((await suffix.arrayBuffer()).byteLength).toBe(20)
    const invalid = await handle(new Request(base, { headers: { ...mediaHeaders, Range: 'bytes=0-1,4-9' } }), context)
    expect(invalid.status).toBe(416)
    expect(invalid.headers.get('Content-Range')).toBe(`bytes */${asset.bytes}`)
    expect(store.getWithMetadata).toHaveBeenCalledWith(licensedMediaObjectKey('music09.mp3', manifest), { type: 'arrayBuffer' })
  })

  it('[U09353] serves full same-origin catalogue playback but rejects missing or mismatched private objects', async() => {
    const { handle, store } = fixture()
    const headers = { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'empty' }
    const response = await handle(new Request(base, { headers }), context)
    expect(response.status).toBe(200)
    expect((await response.arrayBuffer()).byteLength).toBe(asset.bytes)
    store.getWithMetadata.mockResolvedValueOnce(null)
    expect((await handle(new Request(base, { headers }), context)).status).toBe(404)
    store.getWithMetadata.mockResolvedValueOnce({ data: new Uint8Array(asset.bytes).fill(1).buffer, metadata: { bytes: asset.bytes, sha256: 'wrong' } })
    expect((await handle(new Request(base, { headers }), context)).status).toBe(404)
  })
})

import { getStore } from '@netlify/blobs'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { LICENSED_PERK_MEDIA, LICENSED_MEDIA_REGION, LICENSED_MEDIA_STORE, licensedMediaObjectKey } from '../src/audio/licensedDevMedia.js'

const SITE_ID = 'd6ca36aa-483b-411a-ac6d-bcca8248a6d6'
const digest = value => createHash('sha256').update(value).digest('hex')
const [dir, mode] = process.argv.slice(2)
const valid = (bytes, asset) => bytes?.byteLength === asset.bytes && digest(Buffer.from(bytes)) === asset.sha256

if (!dir || !['--check-only', '--verify', '--seed'].includes(mode) || process.argv.length !== 4) {
  console.error('Usage: node scripts/seed-dev-licensed-perk-media.mjs PRIVATE_ASSET_DIRECTORY --check-only|--verify|--seed')
  process.exitCode = 1
} else {
  try {
    // All exact local files must pass before any API access, let alone upload.
    const assets = []
    for (const [name, asset] of Object.entries(LICENSED_PERK_MEDIA)) {
      const bytes = await readFile(path.resolve(dir, name))
      if (!valid(bytes, asset)) throw new Error('Local integrity failure')
      assets.push({ name, asset, bytes })
      console.log(`Verified local ${name} (${asset.bytes} bytes)`)
    }
    if (mode !== '--check-only') {
      // Only a token supplied privately by the owner to this process is used.
      // No app login state, stored credentials or CLI configuration is read.
      const token = process.env.NETLIFY_AUTH_TOKEN
      if (!token) throw new Error('Owner token required')
      const store = getStore({ name: LICENSED_MEDIA_STORE, siteID: SITE_ID,
        token, region: LICENSED_MEDIA_REGION, consistency: 'strong' })
      for (const { name, asset, bytes } of assets) {
        const key = licensedMediaObjectKey(name, LICENSED_PERK_MEDIA)
        let remote = await store.get(key, { type: 'arrayBuffer' })
        if (remote === null && mode === '--seed') {
          await store.set(key, new Blob([bytes], { type: 'audio/wav' }), {
            onlyIfNew: true, metadata: { bytes: asset.bytes, sha256: asset.sha256 }
          })
          remote = await store.get(key, { type: 'arrayBuffer' })
        }
        if (!valid(remote, asset)) throw new Error('Remote integrity failure')
        console.log(`Verified private remote ${name} (${asset.bytes} bytes)`)
      }
      console.log('Both private perk SFX objects verified. Dev readiness may now be separately enabled by the owner.')
    } else console.log('Local integrity check only; no API call, upload or readiness change.')
  } catch {
    // SDK failures can contain authenticated URLs. Do not log them.
    console.error('Perk media integrity, storage or authorization check failed. Do not enable Dev readiness.')
    process.exitCode = 1
  }
}

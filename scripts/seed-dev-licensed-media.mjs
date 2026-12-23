import { getStore } from '@netlify/blobs'
import { createHash } from 'node:crypto'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { LICENSED_DEV_MEDIA, LICENSED_MEDIA_REGION, LICENSED_MEDIA_STORE, licensedMediaObjectKey } from '../src/audio/licensedDevMedia.js'

const SITE_ID = 'd6ca36aa-483b-411a-ac6d-bcca8248a6d6'
const CLI_VERSION = '27.33.0'
const dir = process.argv[2]
const useCli = process.argv[3] === '--cli'
const token = process.env.NETLIFY_AUTH_TOKEN
const digest = value => createHash('sha256').update(value).digest('hex')

function netlify(...args) {
  // Uses the owner's official CLI login without extracting or printing its token.
  return execFileSync('npm', ['exec', '--yes', '--package', `netlify-cli@${CLI_VERSION}`, '--', 'netlify', ...args], {
    encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'pipe']
  })
}

async function seedWithCli(assets) {
  const state = JSON.parse(await readFile('.netlify/state.json', 'utf8'))
  if (state.siteId !== SITE_ID) throw new Error('CLI must be linked to the exact existing CFB project')
  const listing = JSON.parse(netlify('blobs:list', LICENSED_MEDIA_STORE, '--region', LICENSED_MEDIA_REGION, '--json'))
  const objects = Array.isArray(listing) ? listing : listing.blobs
  if (!Array.isArray(objects) || objects.some(item => typeof item.key !== 'string')) throw new Error('Unexpected store listing')
  const existing = new Set(objects.map(item => item.key))
  const temporary = await mkdtemp(path.join(tmpdir(), 'cfb-private-media-'))
  try {
    for (const { name, asset, file } of assets) {
      const key = licensedMediaObjectKey(name)
      if (!existing.has(key)) {
        // Never force an overwrite; fail closed if the CLI reports a conflict.
        netlify('blobs:set', LICENSED_MEDIA_STORE, key, '--input', file, '--region', LICENSED_MEDIA_REGION)
      }
      const output = path.join(temporary, name)
      netlify('blobs:get', LICENSED_MEDIA_STORE, key, '--output', output, '--region', LICENSED_MEDIA_REGION)
      const downloaded = await readFile(output)
      if (downloaded.length !== asset.bytes || digest(downloaded) !== asset.sha256) throw new Error(`Private object verification failed: ${name}`)
      console.log(`Verified ${name} (${asset.bytes} bytes)`)
    }
  } finally { await rm(temporary, { recursive: true, force: true }) }
}

async function seedWithToken(assets) {
  const store = getStore({ name: LICENSED_MEDIA_STORE, siteID: SITE_ID, token, region: LICENSED_MEDIA_REGION, consistency: 'strong' })
  for (const { name, asset, bytes } of assets) {
    const key = licensedMediaObjectKey(name)
    let data = await store.get(key, { type: 'arrayBuffer' })
    if (data === null) {
      await store.set(key, new Blob([bytes], { type: 'audio/mpeg' }), { onlyIfNew: true, metadata: { bytes: asset.bytes, sha256: asset.sha256 } })
      data = await store.get(key, { type: 'arrayBuffer' })
    }
    if (!data || data.byteLength !== asset.bytes || digest(Buffer.from(data)) !== asset.sha256) throw new Error(`Private object verification failed: ${name}`)
    console.log(`Verified ${name} (${asset.bytes} bytes)`)
  }
}

if (!dir || (!useCli && !token) || process.argv.length !== (useCli ? 4 : 3)) {
  console.error('Requires a local directory containing the six verified assets and either --cli after owner Netlify login/link, or NETLIFY_AUTH_TOKEN supplied privately to this process.')
  process.exitCode = 1
} else {
  try {
    const assets = []
    // Verify every local file before any store mutation.
    for (const [name, asset] of Object.entries(LICENSED_DEV_MEDIA)) {
      const file = path.resolve(dir, name)
      const bytes = await readFile(file)
      if (bytes.length !== asset.bytes || digest(bytes) !== asset.sha256) throw new Error(`Invalid asset integrity: ${name}`)
      assets.push({ name, asset, bytes, file })
    }
    if (useCli) await seedWithCli(assets)
    else await seedWithToken(assets)
    console.log('Six private licensed media objects verified. The Dev activation flag can now be enabled.')
  } catch {
    // Do not display SDK/CLI errors containing auth or storage URLs.
    console.error('Private media seed failed. Check local asset integrity, Netlify authorization and exact project link; do not activate Dev yet.')
    process.exitCode = 1
  }
}

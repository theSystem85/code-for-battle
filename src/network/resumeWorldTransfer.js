import { decodeSaveObject } from '../saveFormat.js'
import { savedWorldFingerprint } from './resumableClient.js'

// A prospective restored-world transfer sends the existing normal-save map
// serialization only; never the full save, credentials or private UI state.
// This helper is not a public signalling route. The runtime must invoke it only
// after an authorized host/guest connection has bound the expected world's hash.
const HASH = /^[a-f0-9]{64}$/
const CHUNK_ROOM = 12 * 1024
const RAW_LIMIT = 16 * 1024 * 1024
const COMPRESSED_LIMIT = 4 * 1024 * 1024
const TILE_LIMIT = 200000
const tileKeys = new Set(['cityBuilding', 'cityStreet', 'landLevel', 'cliffLevel', 'cliffApproach', 'burnedFuel', 'type', 'ore', 'oreDensity', 'seedCrystal', 'seedCrystalDensity', 'sulfur', 'sulfurDensity', 'decal', 'decalCounter', 'walkable', 'passable', 'biome', 'shorelineBiome', 'biomeRegion', 'biomeBlend'])
const validHash = value => typeof value === 'string' && HASH.test(value)
const shapeValid = (width, height) => Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0 && width * height <= TILE_LIMIT
const finiteClock = value => Number.isFinite(value) && value >= 0
const encoder = new TextEncoder()
const decoder = new globalThis.TextDecoder('utf-8', { fatal: true })

// Compact-save decoding and live tile serialization may enumerate identical
// fields in different orders. Hash canonical values, never object key order.
function canonicalMapJson(data) {
  return JSON.stringify(data, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value)
}

export function hashResumeMapData(data, crypto = globalThis.crypto) {
  return savedWorldFingerprint(canonicalMapJson(data), crypto)
}

function rejectPrivateFields(value, depth = 0) {
  if (!value || typeof value !== 'object') return
  if (depth > 20) throw new Error('Unsupported restored map metadata depth')
  for (const [key, nested] of Object.entries(value)) {
    if (/^(inviteToken|shortCode|ownerCapability|guestCapability|claimDigest|guestDigest|password|apiKey|secret|authorization|hostId|peerId|gameInstanceId|__proto__|constructor|prototype)$/i.test(key)) throw new Error('Private or unexpected restored map field')
    if (typeof nested === 'object') rejectPrivateFields(nested, depth + 1)
  }
}

function validateMap(data, width, height) {
  if (!data || !Array.isArray(data.mapTileState) || data.mapTileState.length !== height) throw new Error('Invalid restored map shape')
  for (const row of data.mapTileState) {
    if (!Array.isArray(row) || row.length !== width) throw new Error('Invalid restored map width')
    for (const tile of row) {
      if (!tile || typeof tile !== 'object' || Array.isArray(tile) || typeof tile.type !== 'string' || tile.type.length > 64 || Object.keys(tile).some(key => !tileKeys.has(key))) throw new Error('Invalid restored map tile')
      if (tile.landLevel != null && (!Number.isInteger(tile.landLevel) || Math.abs(tile.landLevel) > 10)) throw new Error('Invalid restored land level')
    }
  }
  if (Object.keys(data).some(key => !['mapTileState', 'riverRoute', 'mapTopologySheets'].includes(key))) throw new Error('Unexpected restored map payload')
  rejectPrivateFields(data)
}

async function collectBounded(stream, limit) {
  const reader = stream.getReader()
  const chunks = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > limit) { await reader.cancel(); throw new Error('Restored map exceeds bounded transfer size') }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const joined = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length }
  return joined
}

function manifestShape(manifest) {
  const { version, saveHash, mapHash, width, height, simulationTime, gameTime, rawBytes, compressedBytes, chunkBytes, chunks } = manifest || {}
  if (version !== 1 || !validHash(saveHash) || !validHash(mapHash) || !shapeValid(width, height) || !finiteClock(simulationTime) || !finiteClock(gameTime) || !Number.isSafeInteger(rawBytes) || rawBytes < 1 || rawBytes > RAW_LIMIT || !Number.isSafeInteger(compressedBytes) || compressedBytes < 1 || compressedBytes > COMPRESSED_LIMIT || chunkBytes !== CHUNK_ROOM || chunks !== Math.ceil(compressedBytes / chunkBytes)) throw new Error('Invalid resumed-world manifest')
  return { version, saveHash, mapHash, width, height, simulationTime, gameTime, rawBytes, compressedBytes, chunkBytes, chunks }
}

export async function buildResumeWorldTransfer(serializedSave, crypto = globalThis.crypto) {
  if (typeof serializedSave !== 'string' || encoder.encode(serializedSave).length > RAW_LIMIT * 2) throw new Error('Saved world exceeds supported resume size')
  const save = decodeSaveObject(serializedSave)
  const state = typeof save.state === 'string' ? JSON.parse(save.state) : save.state
  const { mapTilesX: width, mapTilesY: height, simulationTime, gameTime = simulationTime / 1000, mapTopologySheets } = state?.gameState || {}
  if (!shapeValid(width, height) || !finiteClock(simulationTime)) throw new Error('Saved world lacks exact map and clock metadata')
  const data = { mapTileState: state.mapTileState, riverRoute: state.riverRoute, mapTopologySheets }
  validateMap(data, width, height)
  const serializedMap = canonicalMapJson(data)
  const raw = encoder.encode(serializedMap)
  if (raw.length > RAW_LIMIT || typeof globalThis.CompressionStream === 'undefined') throw new Error('Bounded map compression unavailable')
  const compressed = await collectBounded(new Blob([raw]).stream().pipeThrough(new globalThis.CompressionStream('gzip')), COMPRESSED_LIMIT)
  const manifest = manifestShape({ version: 1, saveHash: await savedWorldFingerprint(serializedSave, crypto), mapHash: await savedWorldFingerprint(serializedMap, crypto), width, height, simulationTime, gameTime, rawBytes: raw.length, compressedBytes: compressed.length, chunkBytes: CHUNK_ROOM, chunks: Math.ceil(compressed.length / CHUNK_ROOM) })
  const world = await savedWorldFingerprint(JSON.stringify(manifest), crypto)
  return {
    world, manifest,
    getChunk(index) {
      if (!Number.isSafeInteger(index) || index < 0 || index >= manifest.chunks) throw new Error('Invalid restored map chunk index')
      const data = compressed.subarray(index * CHUNK_ROOM, (index + 1) * CHUNK_ROOM)
      return { index, data: globalThis.btoa(String.fromCharCode(...data)) }
    }
  }
}

export async function createResumeWorldReceiver(expectedWorld, incomingManifest, crypto = globalThis.crypto) {
  const manifest = manifestShape(incomingManifest)
  if (!validHash(expectedWorld) || Object.keys(incomingManifest).length !== Object.keys(manifest).length || await savedWorldFingerprint(JSON.stringify(manifest), crypto) !== expectedWorld) throw new Error('Restored map does not match the authorized world')
  const compressed = new Uint8Array(manifest.compressedBytes)
  const seen = new Uint8Array(manifest.chunks)
  let received = 0
  return {
    accept(chunk) {
      const { index, data } = chunk || {}
      if (!Number.isSafeInteger(index) || index < 0 || index >= manifest.chunks || typeof data !== 'string' || data.length > Math.ceil(CHUNK_ROOM / 3) * 4) throw new Error('Invalid restored map chunk')
      const expectedLength = Math.min(CHUNK_ROOM, manifest.compressedBytes - index * CHUNK_ROOM)
      const decoded = Uint8Array.from(globalThis.atob(data), byte => byte.charCodeAt(0))
      if (decoded.length !== expectedLength) throw new Error('Invalid restored map chunk length')
      const offset = index * CHUNK_ROOM
      if (seen[index]) {
        if (decoded.some((byte, position) => byte !== compressed[offset + position])) throw new Error('Conflicting restored map chunk')
        return false
      }
      compressed.set(decoded, offset)
      seen[index] = 1
      received++
      return true
    },
    async finish() {
      if (received !== manifest.chunks || typeof globalThis.DecompressionStream === 'undefined') throw new Error('Restored map transfer incomplete')
      const raw = await collectBounded(new Blob([compressed]).stream().pipeThrough(new globalThis.DecompressionStream('gzip')), manifest.rawBytes)
      if (raw.length !== manifest.rawBytes) throw new Error('Restored map size mismatch')
      const serialized = decoder.decode(raw)
      if (await savedWorldFingerprint(serialized, crypto) !== manifest.mapHash) throw new Error('Restored map fingerprint mismatch')
      const data = JSON.parse(serialized)
      validateMap(data, manifest.width, manifest.height)
      return { ...data, manifest, world: expectedWorld }
    }
  }
}

/* global Buffer, console, process */
/**
 * Host-only allowlisted supplied asset pack builder (protocol 4, track A).
 *
 * Default deny. A reviewed local manifest lists neutral ordinary asset paths,
 * types, sha256 digests and license approvals. This module verifies the bytes
 * against that manifest and emits a metadata-only lock. Asset bytes never
 * enter model prompts, workers, telemetry or the run manifest. Only verified
 * media is materialized into the final project at sanitized destinations.
 *
 * Rejections: symlinks, hard links, traversal, scriptable/container extras,
 * unexpected formats, assets above 8 MiB, packs above 128 MiB, unapproved
 * licenses, duplicate logical names or digests, unknown manifest keys.
 *
 * CLI:
 *   node pack.mjs build --manifest <reviewed.json> --out <lock.json>
 *   node pack.mjs verify --lock <lock.json>
 */
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync, openSync, fstatSync, readSync, closeSync, constants } from 'node:fs'
import { resolve, sep } from 'node:path'

export const PACK_VERSION = 1
export const PROTOCOL = 4
export const MAX_MEDIA = 8 * 1024 * 1024
export const MAX_PACK_BYTES = 128 * 1024 * 1024
export const MAX_ENTRIES = 64
export const KIND_EXT = { image: 'webp', video: 'webm', sfx: 'wav', voice: 'wav' }
export const KINDS = Object.keys(KIND_EXT)
export const ORIGINS = ['original-neutral', 'commissioned-original', 'approved-public-domain']

// Clearer errors than the generic default-deny message. Never admissible.
const DANGEROUS_EXT = new Set([
  'js', 'mjs', 'cjs', 'ts', 'jsx', 'tsx', 'html', 'htm', 'xhtml', 'sh', 'bash', 'zsh', 'fish',
  'py', 'rb', 'pl', 'lua', 'exe', 'dll', 'so', 'dylib', 'jar', 'war', 'wasm', 'com', 'bat', 'cmd',
  'ps1', 'vbs', 'jsl', 'app', 'deb', 'rpm', 'apk', 'iso', 'dmg', 'img',
  'tar', 'gz', 'tgz', 'zip', '7z', 'rar', 'bz2', 'xz', 'zst', 'ice', 'arc',
  'svg', 'svgz', 'xml', 'json', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'md', 'txt', 'pdf',
  'class', 'pyc', 'pyo'
])

export class PackError extends Error {
  constructor(reason) {
    super(`pack: ${reason}`)
    this.name = 'PackError'
    this.reason = reason
  }
}

export function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function requireKeys(obj, keys, what) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new PackError(`${what}: not an object`)
  const actual = Object.keys(obj)
  if (actual.length !== keys.length || keys.some(k => !actual.includes(k))) {
    throw new PackError(`${what}: unknown or missing keys (${actual.sort().join(',') || 'none'})`)
  }
}

function boundedString(value, min, max, what) {
  if (typeof value !== 'string' || value.length < min || value.length > max) throw new PackError(`${what}: length bounds`)
  return value
}

/* ---------------- verified format metadata ---------------- */

function riff(buf, tag) {
  if (buf.length < 12) throw new PackError('riff: truncated')
  if (buf.slice(0, 4).toString('latin1') !== 'RIFF') throw new PackError('riff: missing RIFF magic')
  if (buf.slice(8, 12).toString('latin1') !== tag) throw new PackError(`riff: missing ${tag} form type`)
  const size = buf.readUInt32LE(4)
  if (size + 8 !== buf.length || size < 4) throw new PackError('riff: size out of bounds')
  return size
}

const WEBP_FOURCC = new Set(['VP8 ', 'VP8L', 'VP8X', 'ANIM', 'ANMF', 'ALPH'])

export function verifyWebp(buf) {
  riff(buf, 'WEBP')
  const fourcc = buf.slice(12, 16).toString('latin1')
  if (!WEBP_FOURCC.has(fourcc)) throw new PackError('webp: unknown or scriptable payload fourcc')
}

// Minimal bounded EBML reader. Rejects unknown sizes, depth and element caps.
function vintLen(b, isId) {
  if (isId) {
    for (let i = 0; i < 8; i++) if (b & (0x80 >> i)) return i + 1
    throw new PackError('webm: invalid element id')
  }
  let n = 0
  while (n < 8 && !(b & (0x80 >> n))) n++
  if (n >= 7) throw new PackError('webm: unknown or oversized vint')
  return n + 1
}

function vintValue(buf, pos, len) {
  let value = buf[pos] & (0xFF >> len)
  if (len === 1 && (buf[pos] & 0x80) === 0) throw new PackError('webm: invalid vint')
  for (let i = 1; i < len; i++) value = value * 256 + buf[pos + i]
  return value
}

function subElements(buf, start, end, wantId, depth, budget) {
  // Returns concatenated payloads of matching direct children, or descends when
  // wantId is null. Bounded by depth and element budget.
  const found = []
  let p = start
  while (p < end) {
    if (--budget.count <= 0) throw new PackError('webm: element budget exceeded')
    if (depth <= 0) throw new PackError('webm: depth limit exceeded')
    const idLen = vintLen(buf[p], true)
    if (p + idLen >= end) throw new PackError('webm: truncated id')
    const id = buf.slice(p, p + idLen).toString('hex')
    const sizeLen = vintLen(buf[p + idLen], false)
    if (p + idLen + sizeLen > end) throw new PackError('webm: truncated size')
    const size = vintValue(buf, p + idLen, sizeLen)
    const data = p + idLen + sizeLen
    if (size > end - data) throw new PackError('webm: truncated element')
    if (wantId === null || id === wantId) found.push({ id, data, size })
    p = data + size
  }
  return found
}

export function verifyWebm(buf) {
  if (buf.length < 4 || buf[0] !== 0x1a || buf[1] !== 0x45 || buf[2] !== 0xdf || buf[3] !== 0xa3) {
    throw new PackError('webm: missing EBML magic')
  }
  const budget = { count: 250000 }
  const trackTypes = new Set()
  let sawVideo = false
  let sawSegment = false
  const walk = (start, end, depth) => {
    for (const el of subElements(buf, start, end, null, depth, budget)) {
      if (el.id === '1a45dfa3') {
        // EBML header: DocType must be webm.
        const dt = subElements(buf, el.data, el.data + el.size, '4282', depth - 1, budget)[0]
        if (!dt || buf.slice(dt.data, dt.data + dt.size).toString('utf8') !== 'webm') {
          throw new PackError('webm: DocType is not webm')
        }
      } else if (el.id === '18538067') {
        // Segment.
        sawSegment = true
        for (const child of subElements(buf, el.data, el.data + el.size, null, depth - 1, budget)) {
          if (child.id === '1654ae6b') {
            // Tracks.
            for (const entry of subElements(buf, child.data, child.data + child.size, 'ae', depth - 2, budget)) {
              let type = null
              for (const field of subElements(buf, entry.data, entry.data + entry.size, null, depth - 3, budget)) {
                if (field.id === '83' && field.size > 0 && field.size <= 4) {
                  type = 0
                  for (let i = field.data; i < field.data + field.size; i++) type = type * 256 + buf[i]
                }
              }
              if (type === null) throw new PackError('webm: track entry without TrackType')
              trackTypes.add(type)
              if (type === 1) sawVideo = true
            }
          }
        }
      }
    }
  }
  // The leading magic bytes are the EBML header element's own ID.
  walk(0, buf.length, 8)
  if (!sawSegment) throw new PackError('webm: missing segment')
  if (!sawVideo) throw new PackError('webm: missing video track')
  if (trackTypes.has(2)) throw new PackError('webm: audio track present (not silent)')
}

export function verifyWav(buf) {
  riff(buf, 'WAVE')
  let fmt = null
  let data = null
  let p = 12
  while (p + 8 <= buf.length) {
    const id = buf.slice(p, p + 4).toString('latin1')
    const size = buf.readUInt32LE(p + 4)
    if (size > buf.length - p - 8) throw new PackError('wav: chunk out of bounds')
    if (id === 'fmt ') fmt = { data: p + 8, size }
    if (id === 'data') data = { data: p + 8, size }
    p += 8 + size + (size % 2)
  }
  if (!fmt) throw new PackError('wav: missing fmt chunk')
  if (fmt.size < 16) throw new PackError('wav: fmt chunk too small')
  const codec = buf.readUInt16LE(fmt.data)
  const channels = buf.readUInt16LE(fmt.data + 2)
  const rate = buf.readUInt32LE(fmt.data + 4)
  const bits = buf.readUInt16LE(fmt.data + 14)
  if (![1, 3].includes(codec)) throw new PackError('wav: only PCM or IEEE float admitted')
  if (channels < 1 || channels > 2) throw new PackError('wav: channel count out of bounds')
  if (rate < 8000 || rate > 96000) throw new PackError('wav: sample rate out of bounds')
  if (![8, 16, 24, 32].includes(bits)) throw new PackError('wav: bit depth out of bounds')
  if (!data || data.size === 0) throw new PackError('wav: missing or empty data chunk')
}

export function verifyMedia(buf, kind) {
  if (!KINDS.includes(kind)) throw new PackError(`unexpected kind ${kind}`)
  if (KIND_EXT[kind] === 'webp') verifyWebp(buf)
  else if (KIND_EXT[kind] === 'webm') verifyWebm(buf)
  else verifyWav(buf)
}

/* ---------------- safe path resolution ---------------- */

export function safeLibraryPath(root, rel) {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 300) throw new PackError('path: length bounds')
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(rel) || rel.includes('..') || rel.includes('\\') || rel.split('/').some(part => !part || part === '.')) {
    throw new PackError('path: traversal or unsafe characters')
  }
  const rootReal = resolve(root)
  const rootSt = lstatSync(rootReal)
  if (rootSt.isSymbolicLink() || !rootSt.isDirectory()) throw new PackError('path: unsafe library root')
  let current = rootReal
  const parts = rel.split('/')
  parts.forEach((part, i) => {
    current = resolve(current, part)
    if (current !== rootReal && !current.startsWith(rootReal + sep)) throw new PackError('path: escapes library root')
    let st
    try {
      st = lstatSync(current)
    } catch {
      throw new PackError(`path: missing ${part}`)
    }
    if (st.isSymbolicLink()) throw new PackError(`path: symlink component ${part}`)
    if (i < parts.length - 1 && !st.isDirectory()) throw new PackError(`path: not a directory ${part}`)
  })
  const st = lstatSync(current)
  if (!st.isFile()) throw new PackError('path: not a regular file')
  if (st.nlink !== 1) throw new PackError('path: hard link refused')
  return current
}

/** Read only a bounded regular file; recheck opened inode rather than following
 * a swapped symlink. Exact reviewed digest is checked by the caller. */
function readApprovedFile(path, maxBytes) {
  let fd
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const st = fstatSync(fd)
    if (!st.isFile() || st.nlink !== 1 || st.size < 1 || st.size > maxBytes) throw new PackError('file: size/type/link bounds')
    const data = Buffer.alloc(st.size)
    let off = 0
    while (off < data.length) {
      const n = readSync(fd, data, off, data.length - off, off)
      if (!n) throw new PackError('file: truncated during read')
      off += n
    }
    const end = fstatSync(fd)
    if (end.size !== st.size || end.nlink !== 1) throw new PackError('file: changed during read')
    return data
  } catch (error) {
    if (error instanceof PackError) throw error
    throw new PackError('file: could not safely read')
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/* ---------------- manifest validation and lock build ---------------- */

export function validateManifestShape(manifest) {
  requireKeys(manifest, ['version', 'libraryRoot', 'review', 'assets'], 'manifest')
  if (manifest.version !== PACK_VERSION) throw new PackError('manifest: unsupported version')
  if (typeof manifest.libraryRoot !== 'string' || !manifest.libraryRoot.startsWith('/') || manifest.libraryRoot.includes('\0')) {
    throw new PackError('manifest: libraryRoot must be an absolute path')
  }
  requireKeys(manifest.review, ['reviewer', 'date', 'note'], 'review')
  boundedString(manifest.review.reviewer, 1, 120, 'review.reviewer')
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(manifest.review.date || '')) throw new PackError('review.date: expected YYYY-MM-DD')
  boundedString(manifest.review.note, 8, 600, 'review.note')
  if (!Array.isArray(manifest.assets) || manifest.assets.length < 1 || manifest.assets.length > MAX_ENTRIES) {
    throw new PackError('manifest.assets: count bounds')
  }
  const names = new Set()
  const digests = new Set()
  for (const entry of manifest.assets) {
    requireKeys(entry, ['path', 'kind', 'sha256', 'logicalName', 'license'], 'asset entry')
    if (typeof entry.path !== 'string') throw new PackError('asset.path: not a string')
    const ext = entry.path.split('.').pop().toLowerCase()
    if (DANGEROUS_EXT.has(ext)) throw new PackError(`asset ${entry.path}: scriptable, container or documentation format refused`)
    if (!KINDS.includes(entry.kind)) throw new PackError(`asset ${entry.path}: unexpected kind`)
    if (KIND_EXT[entry.kind] !== ext) throw new PackError(`asset ${entry.path}: extension does not match kind`)
    if (!/^[a-f0-9]{64}$/.test(entry.sha256 || '')) throw new PackError(`asset ${entry.path}: sha256 format`)
    if (typeof entry.logicalName !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(entry.logicalName)) {
      throw new PackError(`asset ${entry.path}: unsafe logical name`)
    }
    requireKeys(entry.license, ['id', 'approved', 'origin'], 'license')
    if (entry.license.approved !== true) throw new PackError(`asset ${entry.path}: license not approved`)
    if (typeof entry.license.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 .+_:/-]{0,79}$/.test(entry.license.id)) {
      throw new PackError(`asset ${entry.path}: license id format`)
    }
    if (!ORIGINS.includes(entry.license.origin)) throw new PackError(`asset ${entry.path}: unreviewed license origin`)
    if (names.has(entry.logicalName)) throw new PackError(`asset ${entry.path}: duplicate logical name`)
    if (digests.has(entry.sha256)) throw new PackError(`asset ${entry.path}: duplicate digest`)
    names.add(entry.logicalName)
    digests.add(entry.sha256)
  }
  return manifest
}

export function buildLock(manifestPath) {
  const manifestFile = resolve(manifestPath)
  let st
  try {
    st = lstatSync(manifestFile)
  } catch {
    throw new PackError('manifest: not found')
  }
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) throw new PackError('manifest: not a regular file')
  const raw = readApprovedFile(manifestFile, 1024 * 1024)
  if (raw.length > 1024 * 1024) throw new PackError('manifest: too large')
  const manifest = JSON.parse(raw.toString('utf8'))
  validateManifestShape(manifest)
  const root = resolve(manifest.libraryRoot)
  let rootSt
  try {
    rootSt = lstatSync(root)
  } catch {
    throw new PackError('libraryRoot: not found')
  }
  if (!rootSt.isDirectory()) throw new PackError('libraryRoot: not a directory')
  const assets = []
  let total = 0
  for (const entry of manifest.assets) {
    const file = safeLibraryPath(root, entry.path)
    const fileSt = lstatSync(file)
    if (fileSt.size < 1 || fileSt.size > MAX_MEDIA) throw new PackError(`asset ${entry.path}: size bounds (max 8 MiB)`)
    const data = readApprovedFile(file, MAX_MEDIA)
    if (data.length !== fileSt.size) throw new PackError(`asset ${entry.path}: raced during read`)
    if (sha256(data) !== entry.sha256) throw new PackError(`asset ${entry.path}: sha256 mismatch`)
    verifyMedia(data, entry.kind)
    total += data.length
    if (total > MAX_PACK_BYTES) throw new PackError('pack: total size exceeds 128 MiB')
    assets.push({
      logicalName: entry.logicalName,
      kind: entry.kind,
      sha256: entry.sha256,
      bytes: data.length,
      licenseId: entry.license.id,
      licenseOrigin: entry.license.origin,
      sourcePath: entry.path
    })
  }
  return {
    version: PACK_VERSION,
    protocol: PROTOCOL,
    manifestSha256: sha256(raw),
    review: { ...manifest.review },
    libraryRoot: root,
    assets: assets.sort((a, b) => (a.logicalName < b.logicalName ? -1 : 1)),
    totalBytes: total
  }
}

export function verifyLock(lock) {
  requireKeys(lock, ['version', 'protocol', 'manifestSha256', 'review', 'libraryRoot', 'assets', 'totalBytes'], 'lock')
  if (lock.version !== PACK_VERSION || lock.protocol !== PROTOCOL) throw new PackError('lock: version mismatch')
  if (!/^[a-f0-9]{64}$/.test(lock.manifestSha256 || '')) throw new PackError('lock: manifest digest format')
  if (!Array.isArray(lock.assets) || lock.assets.length < 1 || lock.assets.length > MAX_ENTRIES) throw new PackError('lock: asset count bounds')
  if (typeof lock.libraryRoot !== 'string' || !lock.libraryRoot.startsWith('/')) throw new PackError('lock: invalid library root')
  requireKeys(lock.review, ['reviewer', 'date', 'note'], 'review')
  boundedString(lock.review.reviewer, 1, 120, 'review.reviewer')
  boundedString(lock.review.note, 8, 600, 'review.note')
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(lock.review.date || '')) throw new PackError('lock: review date')
  let total = 0
  const names = new Set()
  const digests = new Set()
  const root = resolve(lock.libraryRoot)
  for (const entry of lock.assets) {
    requireKeys(entry, ['logicalName', 'kind', 'sha256', 'bytes', 'licenseId', 'licenseOrigin', 'sourcePath'], 'lock entry')
    if (!KINDS.includes(entry.kind) || KIND_EXT[entry.kind] !== entry.sourcePath.split('.').pop().toLowerCase()) {
      throw new PackError('lock: kind/extension mismatch')
    }
    if (!/^[a-z][a-z0-9_-]{0,39}$/.test(entry.logicalName || '')) throw new PackError('lock: unsafe logical name')
    if (!/^[a-f0-9]{64}$/.test(entry.sha256 || '')) throw new PackError('lock: digest format')
    if (!ORIGINS.includes(entry.licenseOrigin) || typeof entry.licenseId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 .+_:/-]{0,79}$/.test(entry.licenseId)) {
      throw new PackError('lock: license metadata')
    }
    if (names.has(entry.logicalName) || digests.has(entry.sha256)) throw new PackError('lock: duplicate logical name or digest')
    names.add(entry.logicalName); digests.add(entry.sha256)
    if (!Number.isInteger(entry.bytes) || entry.bytes < 1 || entry.bytes > MAX_MEDIA) throw new PackError('lock: invalid byte count')
    const file = safeLibraryPath(root, entry.sourcePath)
    const data = readApprovedFile(file, MAX_MEDIA)
    if (data.length !== entry.bytes || data.length > MAX_MEDIA) throw new PackError(`lock: ${entry.logicalName} size changed`)
    if (sha256(data) !== entry.sha256) throw new PackError(`lock: ${entry.logicalName} digest mismatch`)
    verifyMedia(data, entry.kind)
    total += data.length
  }
  if (total !== lock.totalBytes || total > MAX_PACK_BYTES) throw new PackError('lock: total size mismatch')
  return lock
}

/**
 * Materialize one verified supplied request into the final project.
 * Returns { file, data, meta } or throws PackError (fail closed).
 */
export function materialize(lock, request) {
  if (typeof request?.id !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(request.id)) throw new PackError('supplied request: unsafe id')
  const entry = lock.assets.find(a => a.logicalName === request.logicalName)
  if (!entry) throw new PackError(`supplied request: unknown logical name ${request.logicalName}`)
  if (entry.kind !== request.kind) throw new PackError(`supplied request: kind mismatch for ${request.logicalName}`)
  const root = resolve(lock.libraryRoot)
  const file = safeLibraryPath(root, entry.sourcePath)
  const data = readApprovedFile(file, MAX_MEDIA)
  if (data.length !== entry.bytes || data.length > MAX_MEDIA) throw new PackError('supplied request: size changed since review')
  if (sha256(data) !== entry.sha256) throw new PackError('supplied request: digest changed since review')
  verifyMedia(data, entry.kind)
  return {
    file: `assets/${request.id}.${KIND_EXT[entry.kind]}`,
    data,
    meta: {
      source: 'supplied',
      id: request.id,
      kind: entry.kind,
      file: `assets/${request.id}.${KIND_EXT[entry.kind]}`,
      sha256: entry.sha256,
      bytes: entry.bytes,
      logicalName: entry.logicalName,
      licenseId: entry.licenseId
    }
  }
}

function main() {
  const [, , command, ...rest] = process.argv
  const args = {}
  for (let i = 0; i < rest.length; i += 2) args[rest[i].replace(/^--/, '')] = rest[i + 1]
  try {
    if (command === 'build' && args.manifest && args.out) {
      const lock = buildLock(args.manifest)
      writeFileSync(resolve(args.out), JSON.stringify(lock, null, 2) + '\n')
      console.log(sha256(readFileSync(resolve(args.out))), args.out, `${lock.assets.length} assets`, `${lock.totalBytes} bytes`)
    } else if (command === 'verify' && args.lock) {
      const lock = verifyLock(JSON.parse(readFileSync(resolve(args.lock), 'utf8')))
      console.log(`lock verified: ${lock.assets.length} assets, ${lock.totalBytes} bytes`)
    } else {
      console.error('usage: node pack.mjs build --manifest <reviewed.json> --out <lock.json>')
      console.error('       node pack.mjs verify --lock <lock.json>')
      process.exitCode = 2
    }
  } catch (err) {
    console.error(err instanceof PackError ? err.message : `pack: unexpected ${err.name}`)
    process.exitCode = 1
  }
}

if (import.meta.main) main()

/* global Buffer */
/**
 * Fake-only edge cases for the protocol 4 host-only supplied asset pack.
 * All media bytes are synthetic containers built in this file; no real asset,
 * network, model or browser is involved.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  MAX_MEDIA, PackError, buildLock, materialize, verifyLock, verifyMedia, verifyWav, verifyWebm, verifyWebp
} from '../../benchmark/v4/pack.mjs'

const REPO = process.cwd()
const PACK_CLI = join(REPO, 'benchmark/v4/pack.mjs')

/* ---------- synthetic neutral media builders (not real assets) ---------- */

const u32le = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const u16le = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }

function fakeWebp(padBytes = 8) {
  const payload = Buffer.concat([Buffer.from('VP8 '), Buffer.alloc(padBytes, 7)])
  return Buffer.concat([Buffer.from('RIFF'), u32le(payload.length + 4), Buffer.from('WEBP'), payload])
}

function vint(size) {
  for (const len of [1, 2, 3, 4]) {
    const max = (1 << (8 * len - 1)) - 1
    if (size <= max) {
      const marker = 0x100 >> len
      const out = [marker | (size >> (8 * (len - 1)))]
      for (let i = len - 2; i >= 0; i--) out.push((size >> (8 * i)) & 0xff)
      return Buffer.from(out)
    }
  }
  throw new Error('vint too big')
}

function ebml(idHex, payload) {
  return Buffer.concat([Buffer.from(idHex, 'hex'), vint(payload.length), payload])
}

function fakeWebm({ video = true, audio = false, docType = 'webm' } = {}) {
  const header = ebml('1a45dfa3', Buffer.concat([ebml('4282', Buffer.from(docType)), ebml('4286', Buffer.from([1]))]))
  const tracks = []
  if (video) tracks.push(ebml('ae', Buffer.concat([ebml('83', Buffer.from([1])), ebml('86', Buffer.from('V_VP8'))])))
  if (audio) tracks.push(ebml('ae', Buffer.concat([ebml('83', Buffer.from([2])), ebml('86', Buffer.from('V_ORBIS'))])))
  const segment = ebml('18538067', Buffer.concat([ebml('1654ae6b', Buffer.concat(tracks)), ebml('1f43b667', Buffer.from([9, 9, 9]))]))
  return Buffer.concat([header, segment])
}

function fakeWav(fill = [0, 1, 2, 3], { codec = 1, channels = 1, rate = 44100, bits = 16, withFmt = true, withData = true } = {}) {
  const chunk = (id, payload) => Buffer.concat([Buffer.from(id), u32le(payload.length), payload])
  const fmt = Buffer.concat([u16le(codec), u16le(channels), u32le(rate), u32le(rate * channels * bits / 8), u16le(channels * bits / 8), u16le(bits)])
  const body = Buffer.concat([
    Buffer.from('WAVE'),
    ...(withFmt ? [chunk('fmt ', fmt)] : []),
    ...(withData ? [chunk('data', Buffer.from(fill))] : [])
  ])
  return Buffer.concat([Buffer.from('RIFF'), u32le(body.length), body])
}

const sha = buf => createHash('sha256').update(buf).digest('hex')

/* ------------------------------- fixtures ------------------------------- */

const dirs = []
function freshLibrary(files) {
  const root = mkdtempSync(join(tmpdir(), 'cfb-pack-'))
  dirs.push(root)
  mkdirSync(join(root, 'town'), { recursive: true })
  for (const [rel, data] of Object.entries(files)) writeFileSync(join(root, rel), data)
  return root
}

function manifestFor(root, entries, overrides = {}) {
  return {
    version: 1,
    libraryRoot: root,
    review: { reviewer: 'unit-test', date: '2026-12-30', note: 'synthetic neutral media for pack verification edge cases' },
    assets: entries,
    ...overrides
  }
}

function entry(root, rel, kind, data, logicalName, licenseOverrides = {}) {
  return {
    path: rel, kind, sha256: sha(data), logicalName,
    license: { id: 'CC0-1.0', approved: true, origin: 'original-neutral', ...licenseOverrides }
  }
}

function writeManifest(manifest) {
  const path = join(dirs[dirs.length - 1], `manifest-${Math.random().toString(16).slice(2)}.json`)
  writeFileSync(path, JSON.stringify(manifest))
  return path
}

let libRoot
let harborWebp
let bayWebm
let clickWav
let welcomeWav

beforeAll(() => {
  harborWebp = fakeWebp()
  bayWebm = fakeWebm()
  clickWav = fakeWav([0, 1, 2, 3])
  welcomeWav = fakeWav([4, 5, 6, 7])
  libRoot = freshLibrary({
    'town/harbor.webp': harborWebp,
    'town/bay.webm': bayWebm,
    'town/cart-click.wav': clickWav,
    'town/welcome.wav': welcomeWav
  })
})

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const standardEntries = () => [
  entry(libRoot, 'town/harbor.webp', 'image', harborWebp, 'harbor'),
  entry(libRoot, 'town/bay.webm', 'video', bayWebm, 'bay'),
  entry(libRoot, 'town/cart-click.wav', 'sfx', clickWav, 'cart-click'),
  entry(libRoot, 'town/welcome.wav', 'voice', welcomeWav, 'welcome')
]

describe('supplied asset pack verification', () => {
  it('[U97001] builds a metadata-only lock from a reviewed manifest and verifies via CLI', () => {
    const manifestPath = writeManifest(manifestFor(libRoot, standardEntries()))
    const lock = buildLock(manifestPath)
    expect(lock.protocol).toBe(4)
    expect(lock.assets.map(a => a.logicalName).sort()).toEqual(['bay', 'cart-click', 'harbor', 'welcome'])
    expect(lock.totalBytes).toBe(harborWebp.length + bayWebm.length + clickWav.length + welcomeWav.length)
    const serialized = JSON.stringify(lock)
    expect(serialized).not.toMatch(/base64|"data"/)
    expect(lock.assets.every(a => /^[a-f0-9]{64}$/.test(a.sha256) && a.licenseId === 'CC0-1.0')).toBe(true)
    // CLI round trip: build then verify the emitted lock.
    const out = join(libRoot, 'lock.json')
    const built = spawnSync(process.execPath, [PACK_CLI, 'build', '--manifest', manifestPath, '--out', out], { encoding: 'utf8' })
    expect(built.status).toBe(0)
    const verified = spawnSync(process.execPath, [PACK_CLI, 'verify', '--lock', out], { encoding: 'utf8' })
    expect(verified.status).toBe(0)
    expect(verified.stdout).toContain('4 assets')
    rmSync(out)
  })

  it('[U97002] refuses symlinks, hard links and traversal paths', () => {
    symlinkSync(join(libRoot, 'town/harbor.webp'), join(libRoot, 'town/link.webp'))
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/link.webp', 'image', harborWebp, 'harbor')
    ])))).toThrow(PackError)
    linkSync(join(libRoot, 'town/harbor.webp'), join(libRoot, 'town/hard.webp'))
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/hard.webp', 'image', harborWebp, 'harbor')
    ])))).toThrow(/hard link/)
    mkdirSync(join(libRoot, 'real-dir'), { recursive: true })
    writeFileSync(join(libRoot, 'real-dir/x.webp'), harborWebp)
    symlinkSync(join(libRoot, 'real-dir'), join(libRoot, 'town/dirlink'))
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/dirlink/x.webp', 'image', harborWebp, 'harbor')
    ])))).toThrow(/symlink component/)
    for (const bad of ['../town/harbor.webp', '/etc/hosts', 'town/../../etc/hosts']) {
      expect(() => buildLock(writeManifest(manifestFor(libRoot, [
        { path: bad, kind: 'image', sha256: sha(harborWebp), logicalName: 'harbor', license: { id: 'CC0-1.0', approved: true, origin: 'original-neutral' } }
      ])))).toThrow(PackError)
    }
    // Restore regular single-link state for the remaining tests.
    rmSync(join(libRoot, 'town/link.webp'))
    rmSync(join(libRoot, 'town/hard.webp'))
    rmSync(join(libRoot, 'town/dirlink'))
  })

  it('[U97003] refuses scriptable, container and unexpected formats by default deny', () => {
    for (const rel of ['town/tool.js', 'town/page.html', 'town/run.sh', 'town/bundle.tar', 'town/icon.svg', 'town/note.txt']) {
      writeFileSync(join(libRoot, rel), Buffer.from('not media at all'))
      expect(() => buildLock(writeManifest(manifestFor(libRoot, [
        { path: rel, kind: 'image', sha256: sha(Buffer.from('not media at all')), logicalName: 'x', license: { id: 'CC0-1.0', approved: true, origin: 'original-neutral' } }
      ]))), rel).toThrow(/refused|does not match kind/)
    }
    // Kind/extension mismatch is refused even for genuine media bytes.
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/harbor.webp', 'video', harborWebp, 'harbor')
    ])))).toThrow(/extension does not match kind/)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/harbor.webp', 'nonsense', harborWebp, 'harbor')
    ])))).toThrow(/unexpected kind/)
  })

  it('[U97004] refuses assets above 8 MiB and packs above 128 MiB', () => {
    const huge = Buffer.concat([fakeWebp(4), Buffer.alloc(MAX_MEDIA)])
    writeFileSync(join(libRoot, 'town/huge.webp'), huge)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/huge.webp', 'image', huge, 'huge')
    ])))).toThrow(/size bounds/)
    // 17 distinct 7.9 MiB assets exceed the 128 MiB pack total.
    const entries = []
    for (let i = 0; i < 17; i++) {
      const part = Buffer.concat([fakeWebp(4), Buffer.alloc(Math.floor(7.9 * 1024 * 1024), i + 1)])
      part.writeUInt32LE(part.length - 8, 4)
      const rel = `town/big-${i}.webp`
      writeFileSync(join(libRoot, rel), part)
      entries.push(entry(libRoot, rel, 'image', part, `big-${i}`))
    }
    expect(() => buildLock(writeManifest(manifestFor(libRoot, entries)))).toThrow(/128 MiB/)
    for (const rel of entries.map(e => e.path)) rmSync(join(libRoot, rel))
    rmSync(join(libRoot, 'town/huge.webp'), { force: true })
  })

  it('[U97005] verifies WebP, silent WebM and WAV container metadata', () => {
    expect(() => verifyWebp(harborWebp)).not.toThrow()
    expect(() => verifyWebm(bayWebm)).not.toThrow()
    expect(() => verifyWav(clickWav)).not.toThrow()
    expect(() => verifyMedia(harborWebp, 'image')).not.toThrow()
    expect(() => verifyMedia(bayWebm, 'video')).not.toThrow()
    expect(() => verifyMedia(clickWav, 'sfx')).not.toThrow()
    expect(() => verifyMedia(clickWav, 'voice')).not.toThrow()
    expect(() => verifyMedia(harborWebp, 'video')).toThrow(PackError)
  })

  it('[U97006] refuses audio-bearing WebM, WebP magic mismatches and malformed WAV', () => {
    expect(() => verifyWebm(fakeWebm({ audio: true }))).toThrow(/audio track present \(not silent\)/)
    expect(() => verifyWebm(fakeWebm({ video: false }))).toThrow(/missing video track/)
    expect(() => verifyWebm(fakeWebm({ docType: 'wav' }))).toThrow(/DocType is not webm/)
    expect(() => verifyWebm(Buffer.from('not ebml at all'))).toThrow(/EBML magic/)
    expect(() => verifyWebp(Buffer.concat([Buffer.from('RIFF'), u32le(4), Buffer.from('WAVE'), Buffer.alloc(0)]))).toThrow(/WEBP/)
    expect(() => verifyWebp(Buffer.concat([Buffer.from('RIFF'), u32le(12), Buffer.from('WEBP'), Buffer.from('JPEG'), Buffer.alloc(4)]))).toThrow(/fourcc/)
    expect(() => verifyWav(fakeWav([0], { withFmt: false }))).toThrow(/missing fmt chunk/)
    expect(() => verifyWav(fakeWav([0], { withData: false }))).toThrow(/missing or empty data chunk/)
    expect(() => verifyWav(fakeWav([0], { codec: 2 }))).toThrow(/PCM or IEEE float/)
    expect(() => verifyWav(fakeWav([0], { channels: 5 }))).toThrow(/channel count/)
    expect(() => verifyWav(fakeWav([0], { rate: 3000 }))).toThrow(/sample rate/)
    expect(() => verifyWav(fakeWav([0], { bits: 12 }))).toThrow(/bit depth/)
  })

  it('[U97007] requires approved licenses, safe logical names and unique entries', () => {
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/harbor.webp', 'image', harborWebp, 'harbor', { approved: false })
    ])))).toThrow(/license not approved/)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/harbor.webp', 'image', harborWebp, 'harbor', { origin: 'random-internet' })
    ])))).toThrow(/unreviewed license origin/)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/harbor.webp', 'image', harborWebp, 'Bad Name')
    ])))).toThrow(/unsafe logical name/)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/harbor.webp', 'image', harborWebp, 'harbor'),
      entry(libRoot, 'town/bay.webm', 'video', bayWebm, 'harbor')
    ])))).toThrow(/duplicate logical name/)
    writeFileSync(join(libRoot, 'town/harbor-copy.webp'), harborWebp)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [
      entry(libRoot, 'town/harbor.webp', 'image', harborWebp, 'harbor'),
      entry(libRoot, 'town/harbor-copy.webp', 'image', harborWebp, 'harbor2')
    ])))).toThrow(/duplicate digest/)
    rmSync(join(libRoot, 'town/harbor-copy.webp'))
  })

  it('[U97008] refuses unknown manifest keys, missing review metadata and bad roots', () => {
    const base = standardEntries()
    expect(() => buildLock(writeManifest(manifestFor(libRoot, base, { extra: true })))).toThrow(/unknown or missing keys/)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, [{ ...base[0], extra: 1 }])))).toThrow(/unknown or missing keys/)
    const noNote = manifestFor(libRoot, base)
    delete noNote.review.note
    expect(() => buildLock(writeManifest(noNote))).toThrow(/unknown or missing keys/)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, base, { version: 2 })))).toThrow(/unsupported version/)
    expect(() => buildLock(writeManifest(manifestFor(libRoot, base, { libraryRoot: 'relative/path' })))).toThrow(/absolute path/)
  })

  it('[U97009] lock verification re-checks sources and catches tampering', () => {
    const lock = buildLock(writeManifest(manifestFor(libRoot, standardEntries())))
    expect(() => verifyLock(lock)).not.toThrow()
    const tampered = JSON.parse(JSON.stringify(lock))
    tampered.assets[0].sha256 = 'f'.repeat(64)
    expect(() => verifyLock(tampered)).toThrow(/digest mismatch/)
    const backup = readFileSync(join(libRoot, 'town/harbor.webp'))
    const mutated = Buffer.from(backup)
    mutated[mutated.length - 1] ^= 0xff // same size, different digest
    writeFileSync(join(libRoot, 'town/harbor.webp'), mutated)
    expect(() => verifyLock(lock)).toThrow(/digest mismatch/)
    writeFileSync(join(libRoot, 'town/harbor.webp'), backup)
    expect(() => verifyLock(lock)).not.toThrow()
  })

  it('[U97010] materializes verified bytes at sanitized destinations only', () => {
    const lock = buildLock(writeManifest(manifestFor(libRoot, standardEntries())))
    const mat = materialize(lock, { id: 'art', kind: 'image', logicalName: 'harbor' })
    expect(mat.file).toBe('assets/art.webp')
    expect(sha(mat.data)).toBe(sha(harborWebp))
    expect(mat.meta.source).toBe('supplied')
    expect(mat.meta.licenseId).toBe('CC0-1.0')
    expect(() => materialize(lock, { id: 'x', kind: 'video', logicalName: 'harbor' })).toThrow(/kind mismatch/)
    expect(() => materialize(lock, { id: 'x', kind: 'image', logicalName: 'missing' })).toThrow(/unknown logical name/)
    expect(() => materialize(lock, { id: '../evil', kind: 'image', logicalName: 'harbor' })).toThrow(/unsafe id/)
    const backup = readFileSync(join(libRoot, 'town/harbor.webp'))
    const mutated = Buffer.from(backup)
    mutated[mutated.length - 1] ^= 0xff // same size, different digest
    writeFileSync(join(libRoot, 'town/harbor.webp'), mutated)
    expect(() => materialize(lock, { id: 'art', kind: 'image', logicalName: 'harbor' })).toThrow(/digest changed/)
    writeFileSync(join(libRoot, 'town/harbor.webp'), backup)
  })
})

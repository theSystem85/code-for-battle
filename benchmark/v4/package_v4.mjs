/* global Buffer, URL, console, process */
/**
 * Reproducible, disjoint bundles for protocol 4. Run from benchmark/ in the
 * checkout: node v4/package_v4.mjs <dest-dir>.
 *
 * The controller bundle is the trusted host side (controller, isolation
 * runtime, pack builder, telemetry, frozen input locks and schemas). The
 * judge bundle is the separate grading side. Fixtures, runs, generated media,
 * logs and inventories never enter either bundle. Archives are written with
 * fixed USTAR metadata (mtime 0, uid/gid 0, mode 0644), so two builds are
 * byte-identical; verify against v4/SHA256SUMS.
 */
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { frozen } from './run.mjs'

const HERE = resolve(fileURLToPath(new URL('.', import.meta.url)))
const ROOT = resolve(HERE, '..')

export const FILES = {
  controller: ['.gitignore', 'baseline.txt', 'v4/runtime.mjs', 'v4/run.mjs', 'v4/assets.mjs',
    'v4/pack.mjs', 'v4/telemetry.mjs', 'v4/inputs.json', 'v4/pack-manifest.schema.json',
    'v4/input/worker-v4.md', 'v4/input/supplied.schema.json'],
  judge: ['v4/judge/browser.cjs', 'v4/inputs.json']
}

const sha = data => createHash('sha256').update(data).digest('hex')

function octal(value, width) {
  return value.toString(8).padStart(width - 1, '0') + ' '
}

function ustarFile(name, data) {
  if (name.length > 100) throw new Error(`member name too long: ${name}`)
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write('0000644 ', 100, 8, 'ascii') // mode
  header.write('0000000 ', 108, 8, 'ascii') // uid
  header.write('0000000 ', 116, 8, 'ascii') // gid
  header.write(octal(data.length, 12), 124, 12, 'ascii') // size
  header.write('00000000000 ', 136, 12, 'ascii') // mtime: fixed zero
  header.write('        ', 148, 8, 'ascii') // checksum placeholder (spaces)
  header.write('0', 156, 1, 'ascii') // typeflag: regular file
  header.write('ustar', 257, 5, 'ascii')
  header.write('00', 262, 2, 'ascii') // version
  let sum = 0
  for (const byte of header) sum += byte
  header.write(octal(sum, 7).slice(0, 6) + '\0 ', 148, 8, 'ascii') // checksum
  const pad = (512 - (data.length % 512)) % 512
  return Buffer.concat([header, data, Buffer.alloc(pad)])
}

export function buildTarBytes(members) {
  const parts = []
  for (const member of members) {
    const src = resolve(ROOT, member)
    if (resolve(src) !== src) throw new Error('unsafe package member')
    const st = lstatSync(src)
    if (!st.isFile() || st.isSymbolicLink()) throw new Error('unsafe package member')
    parts.push(ustarFile(member, readFileSync(src)))
  }
  parts.push(Buffer.alloc(1024))
  return Buffer.concat(parts)
}

export async function build(dest) {
  const [, lock] = frozen()
  const expected = JSON.parse(readFileSync(resolve(HERE, 'inputs.json'), 'utf8'))
  if (Object.keys(expected).length !== Object.keys(lock).length || Object.keys(expected).some(k => expected[k] !== lock[k])) {
    throw new Error('input lock mismatch')
  }
  mkdirSync(dest, { recursive: true })
  const sums = []
  for (const [name, members] of Object.entries(FILES)) {
    const path = resolve(dest, `${name}-v4.tar`)
    const bytes = buildTarBytes(members)
    writeFileSync(path, bytes)
    const digest = sha(bytes)
    sums.push(`${digest}  ${name}-v4.tar`)
    console.log(`${digest}  ${name}-v4.tar`)
  }
  return sums
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  if (process.argv.length !== 3) {
    console.error('usage: node package_v4.mjs <dest-dir>')
    process.exitCode = 2
  } else {
    build(process.argv[2]).catch(err => {
      console.error(err.message)
      process.exitCode = 1
    })
  }
}

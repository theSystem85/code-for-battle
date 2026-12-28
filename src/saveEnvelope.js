import { sha256 } from '@noble/hashes/sha2'
import { Inflate } from 'pako'

const magic = [67, 70, 66, 90] // CFBZ
const version = 1
const prefix = 9
const digestSize = 32
export const maxRaw = 64 * 1024 * 1024
const maxFile = maxRaw + 1024 * 1024

export function wrapGzip(gzip, size) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxRaw) throw new RangeError('Invalid input size')
  if (gzip.length + prefix + digestSize > maxFile) throw new RangeError('File too large')
  const bytes = new Uint8Array(prefix + gzip.length + digestSize)
  bytes.set(magic)
  bytes[4] = version
  new DataView(bytes.buffer).setUint32(5, size)
  bytes.set(gzip, prefix)
  bytes.set(sha256(bytes.subarray(0, -digestSize)), bytes.length - digestSize)
  return bytes
}

export async function packFile(file) {
  if (!file.size || file.size > maxRaw) throw new RangeError('Invalid input size')
  const stream = file.stream().pipeThrough(new globalThis.CompressionStream('gzip'))
  const gzip = new Uint8Array(await new Response(stream).arrayBuffer())
  return new Blob([wrapGzip(gzip, file.size)], { type: 'application/octet-stream' })
}

function hasMagic(bytes) {
  return magic.every((byte, i) => bytes[i] === byte)
}

// Synchronous for built-in missions. The same bounded reader works offline
// without Web Crypto, native gzip or a secure browser context.
export function unpackBytes(bytes) {
  if (bytes.length <= prefix + digestSize || bytes.length > maxFile) throw new RangeError('Invalid file size')
  if (!hasMagic(bytes) || bytes[4] !== version) throw new Error('Unsupported envelope')
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(5)
  if (!size || size > maxRaw) throw new RangeError('Invalid decoded size')
  const digest = sha256(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length - digestSize))
  if (digest.some((byte, i) => bytes[bytes.length - digestSize + i] !== byte)) throw new Error('Corrupt envelope')

  const gzip = bytes.subarray(prefix, -digestSize)
  const output = new Uint8Array(size)
  let offset = 0
  const inflater = new Inflate({ windowBits: 31, chunkSize: 32768 })
  inflater.onData = chunk => {
    if (chunk.length > size - offset) throw new RangeError('Decoded overflow')
    output.set(chunk, offset)
    offset += chunk.length
  }
  if (!inflater.push(gzip, true) || !inflater.ended || inflater.err || inflater.strm.avail_in || offset !== size) {
    throw new Error('Invalid compressed payload')
  }
  return output
}

export async function unpackFile(file) {
  if (file.size > maxFile) throw new RangeError('File too large')
  return new Blob([unpackBytes(new Uint8Array(await file.arrayBuffer()))])
}

export function decodeText(bytes) {
  return new globalThis.TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export async function readSaveText(file) {
  if (!file.size || file.size > maxFile) throw new RangeError('Invalid file size')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (hasMagic(bytes)) return decodeText(unpackBytes(bytes))
  if (bytes.length > maxRaw) throw new RangeError('File too large')
  return decodeText(bytes)
}

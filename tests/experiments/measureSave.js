import { packFile, unpackFile } from '../../src/saveEnvelope.js'

export async function measure(file) {
  const original = new Uint8Array(await file.arrayBuffer())
  const encode = [], decode = []
  let restored, packed
  for (let i = 0; i < 6; i++) {
    const start = performance.now()
    packed = await packFile(file)
    const middle = performance.now()
    restored = await unpackFile(packed)
    const end = performance.now()
    if (i) {
      encode.push(middle - start)
      decode.push(end - middle)
    }
    const bytes = new Uint8Array(await restored.arrayBuffer())
    if (bytes.length !== original.length || bytes.some((byte, j) => byte !== original[j])) throw new Error('Byte mismatch')
  }
  const median = samples => samples.sort((a, b) => a - b)[2].toFixed(1)
  const ratio = file.size / packed.size
  return {
    restored,
    row: [file.size, packed.size, (file.size / 1048576).toFixed(3), (packed.size / 1048576).toFixed(3),
      ratio.toFixed(2), (100 - 100 / ratio).toFixed(2), median(encode), median(decode)].join(' | ')
  }
}

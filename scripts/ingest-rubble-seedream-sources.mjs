#!/usr/bin/env node
/**
 * Copy Seedream PNG rubble sources into building_rubble_3x3_source_vN.webp (192×192).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(ROOT, 'docs/asset-sources/rubble-seedream-1419')

const inputs = process.argv.slice(2)
if (inputs.length !== 5) {
  console.error('Usage: node scripts/ingest-rubble-seedream-sources.mjs <v1.png> <v2.png> ... <v5.png>')
  process.exit(1)
}

for (let i = 0; i < 5; i++) {
  const src = inputs[i]
  if (!fs.existsSync(src)) throw new Error(`Missing ${src}`)
  const out = path.join(OUT_DIR, `building_rubble_3x3_source_v${i + 1}.webp`)
  const { data, info } = await sharp(src).resize(192, 192, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let j = 0; j < data.length; j += 4) {
    if (data[j + 3] < 12) {
      data[j] = 0
      data[j + 1] = 0
      data[j + 2] = 0
      data[j + 3] = 0
    }
  }
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .webp({ quality: 85, alphaQuality: 85, effort: 6 })
    .toFile(out)
  console.log('wrote', path.relative(ROOT, out))
}
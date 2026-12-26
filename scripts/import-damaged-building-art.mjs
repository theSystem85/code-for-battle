#!/usr/bin/env node
/**
 * Resize raw Grok Imagine outputs into prepared damaged building WebP assets.
 * FEAT-8e783c762f2b449f95ed648f0e4ebc4b
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { buildingImageMap } from '../src/buildingImageMap.js'
import { getBuildingDamagedImagePath } from '../src/buildingDamagedPaths.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RAW_DIRS = [
  '/opt/cursor/artifacts/building-damaged-raw',
  '/opt/cursor/artifacts/assets'
]

async function processKey(key) {
  const intactRel = key === 'mineClearance'
    ? 'images/map/buildings/mineclearance_map.webp'
    : buildingImageMap[key]
  const damagedRel = getBuildingDamagedImagePath(key, buildingImageMap)
  if (!intactRel || !damagedRel) return { key, status: 'skip' }

  const intactPath = path.join(ROOT, 'public', intactRel)
  const damagedPath = path.join(ROOT, 'public', damagedRel)
  const { width, height } = await sharp(intactPath).metadata()
  const base = path.basename(intactRel, '.webp')
  const candidates = []
  for (const dir of RAW_DIRS) {
    for (const ext of ['png', 'jpg', 'webp']) {
      candidates.push(path.join(dir, `${key}.${ext}`))
      candidates.push(path.join(dir, `${base}_damaged.${ext}`))
    }
  }
  const src = candidates.find(f => fs.existsSync(f))
  if (!src) return { key, status: 'missing_source' }

  await fs.promises.mkdir(path.dirname(damagedPath), { recursive: true })
  const resized = await sharp(src)
    .resize(width, height, { fit: 'fill' })
    .ensureAlpha()
    .png()
    .toBuffer()

  await sharp(resized)
    .composite([{ input: await sharp(intactPath).ensureAlpha().png().toBuffer(), blend: 'dest-in' }])
    .webp({ quality: 85, alphaQuality: 85, effort: 6 })
    .toFile(damagedPath)
  return { key, status: 'ok', src: path.basename(src) }
}

const keys = [...Object.keys(buildingImageMap).filter(k => k !== 'concreteWall'), 'mineClearance']
const results = []
for (const key of keys) {
  results.push(await processKey(key))
}
const ok = results.filter(r => r.status === 'ok')
const missing = results.filter(r => r.status === 'missing_source')
console.log(JSON.stringify({ processed: ok.length, missing: missing.length, ok, missingKeys: missing.map(m => m.key) }, null, 2))
process.exitCode = missing.length ? 1 : 0
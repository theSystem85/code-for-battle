#!/usr/bin/env node
/**
 * Rebuild damaged building WebP assets with true alpha (no baked checker/white).
 * FEAT-8e783c762f2b449f95ed648f0e4ebc4b — CFB-DAMAGE-ART-1419-QA-2612
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { buildingImageMap } from '../src/buildingImageMap.js'
import { getBuildingDamagedImagePath } from '../src/buildingDamagedPaths.js'
import { repairDamagedPixels } from './lib/building-damage-art-1419-pixels.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WEBP = { quality: 85, alphaQuality: 85, effort: 6 }

async function loadRgba(publicRel) {
  const file = path.join(ROOT, 'public', publicRel)
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

async function processKey(key) {
  const intactRel = key === 'mineClearance'
    ? 'images/map/buildings/mineclearance_map.webp'
    : buildingImageMap[key]
  const damagedRel = getBuildingDamagedImagePath(key, buildingImageMap)
  if (!intactRel || !damagedRel) return { key, status: 'skip' }

  const intact = await loadRgba(intactRel)
  const damagedPath = path.join(ROOT, 'public', damagedRel)
  if (!fs.existsSync(damagedPath)) return { key, status: 'missing_damaged' }

  let damaged = await sharp(damagedPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  if (damaged.info.width !== intact.width || damaged.info.height !== intact.height) {
    const resized = await sharp(damagedPath)
      .resize(intact.width, intact.height, { fit: 'fill' })
      .ensureAlpha()
      .raw()
      .toBuffer()
    damaged = { data: resized, info: { width: intact.width, height: intact.height } }
  }

  const repaired = repairDamagedPixels(
    intact.data,
    damaged.data,
    intact.width,
    intact.height,
    { holeSeed: hashKey(key) }
  )

  const outPath = path.join(ROOT, 'public', damagedRel)
  await fs.promises.mkdir(path.dirname(outPath), { recursive: true })
  await sharp(repaired, { raw: { width: intact.width, height: intact.height, channels: 4 } })
    .webp(WEBP)
    .toFile(outPath)

  return { key, status: 'ok', out: damagedRel }
}

function hashKey(key) {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const keys = [...Object.keys(buildingImageMap).filter(k => k !== 'concreteWall'), 'mineClearance']
const results = []
for (const key of keys) {
  results.push(await processKey(key))
}
const failed = results.filter(r => r.status !== 'ok' && r.status !== 'skip')
console.log(JSON.stringify({
  repaired: results.filter(r => r.status === 'ok').length,
  failed
}, null, 2))
process.exitCode = failed.length ? 1 : 0
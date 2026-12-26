#!/usr/bin/env node
/**
 * Post-process Grok Imagine raw output into damaged building WebP assets.
 * Usage: node scripts/process-damaged-building-raw.mjs <key> <rawInput> <intactPublicWebp> <outDamagedWebp>
 */
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const [key, rawInput, intactWebp, outDamagedWebp] = process.argv.slice(2)
if (!key || !rawInput || !intactWebp || !outDamagedWebp) {
  console.error('Usage: node scripts/process-damaged-building-raw.mjs <key> <rawInput> <intactPublicWebp> <outDamagedWebp>')
  process.exit(1)
}

const rawPng = `/opt/cursor/artifacts/building-damaged-raw/${key}.png`
const { width, height } = await sharp(intactWebp).metadata()
if (!width || !height) {
  throw new Error(`Could not read dimensions from ${intactWebp}`)
}

fs.mkdirSync(path.dirname(rawPng), { recursive: true })
fs.mkdirSync(path.dirname(outDamagedWebp), { recursive: true })

await sharp(rawInput)
  .ensureAlpha()
  .png()
  .toFile(rawPng)

const resized = await sharp(rawPng)
  .resize(width, height, { fit: 'fill' })
  .ensureAlpha()
  .png()
  .toBuffer()

await sharp(resized)
  .composite([{ input: await sharp(intactWebp).ensureAlpha().png().toBuffer(), blend: 'dest-in' }])
  .webp({ quality: 85, alphaQuality: 85 })
  .toFile(outDamagedWebp)

const outMeta = await sharp(outDamagedWebp).metadata()
console.log(JSON.stringify({ key, rawPng, outDamagedWebp, width: outMeta.width, height: outMeta.height, ok: outMeta.width === width && outMeta.height === height }))
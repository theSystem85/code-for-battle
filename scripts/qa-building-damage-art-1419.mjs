#!/usr/bin/env node
/**
 * Programmatic alpha QA + contact sheets for building damage art (#1419 QA).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { buildingDamagedImageMap } from '../src/buildingDamagedImageMap.js'
import {
  analyzeExteriorBakedPixels,
  rubbleNineSpotScore,
  rubbleFootprintCoverage,
  isBakedCheckerPixel,
  isBakedWhiteHalo
} from './lib/building-damage-art-1419-pixels.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ARTIFACT_ROOT = process.env.CFB_DAMAGE_ARTIFACT_DIR || '/opt/cursor/artifacts/cfb-damage-art-1419-qa'
const TERRAIN = path.join(ROOT, 'public/images/terrain/source/meadow.webp')
const RUBBLE_VARIANT_STRIDE = 194

export async function qaDamagedBuildings() {
  const results = []
  let failures = 0
  for (const rel of Object.values(buildingDamagedImageMap)) {
    const damagedPath = path.join(ROOT, 'public', rel)
    const intactRel = rel
      .replace('/damaged/', '/')
      .replace('_damaged.webp', '.webp')
      .replace('mineclearance_map.webp', 'mineclearance_map.webp')
    const intactPath = path.join(ROOT, 'public', intactRel)
    const damaged = await sharp(damagedPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    let intactAlpha = damaged.data
    if (fs.existsSync(intactPath)) {
      const intact = await sharp(intactPath)
        .resize(damaged.info.width, damaged.info.height, { fit: 'fill' })
        .ensureAlpha()
        .raw()
        .toBuffer()
      intactAlpha = intact
    }
    const stats = analyzeExteriorBakedPixels(damaged.data, damaged.info.width, damaged.info.height, intactAlpha)
    const ok = stats.exteriorSamples === 0 || (stats.bakedChecker === 0 && stats.bakedWhite === 0)
    if (!ok) failures++
    results.push({ rel, ok, ...stats })
  }
  return { failures, results }
}

async function qaOneRubbleImage(imagePath, metaBlendMode) {
  const crop = await sharp(imagePath).resize(192, 192, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let bakedChecker = 0
  let bakedWhite = 0
  let strayRgb = 0
  let opaque = 0
  for (let y = 0; y < crop.info.height; y++) {
    for (let x = 0; x < crop.info.width; x++) {
      const i = (y * crop.info.width + x) * 4
      const r = crop.data[i]
      const g = crop.data[i + 1]
      const b = crop.data[i + 2]
      const a = crop.data[i + 3]
      if (a < 12) {
        if (a > 0 && isBakedCheckerPixel(r, g, b, x, y)) bakedChecker++
        if (a > 0 && isBakedWhiteHalo(r, g, b, a)) bakedWhite++
        continue
      }
      if (a > 48) opaque++
    }
  }
  const nineSpot = rubbleNineSpotScore(crop.data, crop.info.width, crop.info.height)
  const footprint = rubbleFootprintCoverage(crop.data, crop.info.width, crop.info.height)
  const tile = Math.floor(crop.info.width / 3)
  let gridCellsCovered = 0
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      let mass = 0
      for (let y = ty * tile; y < (ty + 1) * tile; y++) {
        for (let x = tx * tile; x < (tx + 1) * tile; x++) {
          if (crop.data[(y * crop.info.width + x) * 4 + 3] > 40) mass++
        }
      }
      if (mass > tile * tile * 0.08) gridCellsCovered++
    }
  }
  const ok =
    bakedChecker === 0 &&
    bakedWhite === 0 &&
    strayRgb === 0 &&
    nineSpot.peaks < 7 &&
    gridCellsCovered >= 8
  return {
    ok,
    bakedChecker,
    bakedWhite,
    strayRgb,
    opaque,
    nineSpotPeaks: nineSpot.peaks,
    footprintRatio: footprint.ratio,
    gridCellsCovered,
    blendMode: metaBlendMode
  }
}

export async function qaRubbleVariants() {
  const sheetPath = path.join(ROOT, 'public/images/map/sprite_sheets/building_rubble_3x3.webp')
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/images/map/sprite_sheets/building_rubble_3x3.json'), 'utf8'))
  const sheet = await sharp(sheetPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const variants = []
  let failures = 0

  for (let v = 0; v < 5; v++) {
    const srcPath = path.join(ROOT, `docs/asset-sources/rubble-seedream-1419/building_rubble_3x3_source_v${v + 1}.webp`)
  const sheetVariantPath = sheetPath
    const yStart = v * RUBBLE_VARIANT_STRIDE
    const sheetCheck = await qaOneRubbleImage(
      await sharp(sheetVariantPath)
        .extract({ left: 0, top: yStart, width: 192, height: 192 })
        .toBuffer(),
      meta.blendMode
    )
    const ok = sheetCheck.ok
    if (!ok) failures++
    variants.push({
      variant: v + 1,
      ...sheetCheck
    })
  }
  return { failures, variants, blendMode: meta.blendMode }
}

async function checkerTile(w, h, cell = 16) {
  const buf = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const dark = ((x / cell | 0) + (y / cell | 0)) & 1
      const v = dark ? 40 : 200
      buf[i] = dark ? 220 : 60
      buf[i + 1] = dark ? 40 : 180
      buf[i + 2] = dark ? 200 : 220
      buf[i + 3] = 255
    }
  }
  return buf
}

async function compositeOnBackground(spritePath, bgBuf, bgW, bgH, outPath) {
  const sprite = await sharp(spritePath).ensureAlpha().toBuffer()
  const meta = await sharp(sprite).metadata()
  const canvasW = Math.max(bgW, meta.width + 32)
  const canvasH = Math.max(bgH, meta.height + 32)
  const bgTile = await sharp(bgBuf, { raw: { width: bgW, height: bgH, channels: 4 } })
    .resize(canvasW, canvasH, { fit: 'cover' })
    .raw()
    .toBuffer()
  const left = Math.max(0, Math.floor((canvasW - meta.width) / 2))
  const top = Math.max(0, Math.floor((canvasH - meta.height) / 2))
  await sharp(bgTile, { raw: { width: canvasW, height: canvasH, channels: 4 } })
    .composite([{ input: sprite, left, top }])
    .webp({ quality: 90 })
    .toFile(outPath)
}

export async function writeContactSheets() {
  await fs.promises.mkdir(ARTIFACT_ROOT, { recursive: true })
  const damagedDir = path.join(ARTIFACT_ROOT, 'contact-damaged')
  const rubbleDir = path.join(ARTIFACT_ROOT, 'contact-rubble')
  await fs.promises.mkdir(damagedDir, { recursive: true })
  await fs.promises.mkdir(rubbleDir, { recursive: true })

  const terrainExists = fs.existsSync(TERRAIN)
  const terrainMeta = terrainExists ? await sharp(TERRAIN).metadata() : { width: 256, height: 256 }
  const tW = terrainMeta.width || 256
  const tH = terrainMeta.height || 256
  const terrainBuf = terrainExists
    ? await sharp(TERRAIN).resize(tW, tH).ensureAlpha().raw().toBuffer()
    : await checkerTile(tW, tH, 8)

  const checker = await checkerTile(512, 512, 20)

  for (const rel of Object.values(buildingDamagedImageMap)) {
    const slug = path.basename(rel, '.webp')
    const spritePath = path.join(ROOT, 'public', rel)
    await compositeOnBackground(spritePath, terrainBuf, tW, tH, path.join(damagedDir, `${slug}-terrain.webp`))
    await compositeOnBackground(spritePath, checker, 512, 512, path.join(damagedDir, `${slug}-checker.webp`))
  }

  const rubbleSheet = path.join(ROOT, 'public/images/map/sprite_sheets/building_rubble_3x3.webp')
  for (let v = 0; v < 5; v++) {
    const yStart = v * RUBBLE_VARIANT_STRIDE
    const variantPath = path.join(rubbleDir, `variant-${v + 1}-raw.webp`)
    await sharp(rubbleSheet).extract({ left: 0, top: yStart, width: 192, height: 192 }).webp({ quality: 90 }).toFile(variantPath)
    await compositeOnBackground(variantPath, terrainBuf, tW, tH, path.join(rubbleDir, `variant-${v + 1}-terrain.webp`))
    await compositeOnBackground(variantPath, checker, 512, 512, path.join(rubbleDir, `variant-${v + 1}-checker.webp`))
  }

  const preparedSheet = path.join(ROOT, 'public/images/prepared-map-sprites/building_rubble_3x3.final.webp')
  if (fs.existsSync(preparedSheet)) {
    await compositeOnBackground(preparedSheet, checker, 512, 512, path.join(rubbleDir, 'prepared-final-checker.webp'))
  }

  return { artifactRoot: ARTIFACT_ROOT, damagedDir, rubbleDir }
}

async function main() {
  const damaged = await qaDamagedBuildings()
  const rubble = await qaRubbleVariants()
  const contacts = await writeContactSheets()
  const report = {
    artifactRoot: ARTIFACT_ROOT,
    damaged,
    rubble,
    contacts,
    ok: damaged.failures === 0 && rubble.failures === 0
  }
  const reportPath = path.join(ARTIFACT_ROOT, 'qa-report.json')
  await fs.promises.mkdir(ARTIFACT_ROOT, { recursive: true })
  await fs.promises.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify(report, null, 2))
  process.exitCode = report.ok ? 0 : 1
}

if (import.meta.url === `file://${fileURLToPath(import.meta.url)}`) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
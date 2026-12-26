#!/usr/bin/env node
/**
 * Pack five 192×192 building-rubble variants into building_rubble_3x3.webp + JSON metadata.
 * Tiles are contiguous 64×64 slices (no per-tile resize) for seam-free 3×3 decals.
 * FEAT-8e783c762f2b449f95ed648f0e4ebc4b
 */
import { readFile, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHEET_DIR = path.join(ROOT, 'public/images/map/sprite_sheets')
const VARIANT_COUNT = 5
const GROUP_TILES = 3
const TILE_PX = 64
const GROUP_PX = GROUP_TILES * TILE_PX
const VARIANT_GAP_PX = 2
const WEBP_QUALITY = 85

async function loadVariant(index) {
  const sourceDir = path.join(ROOT, 'docs/asset-sources/rubble-seedream-1419')
  const candidates = [
    path.join(ROOT, 'docs/asset-sources/rubble-openai-1419', `building_rubble_3x3_source_v${index}.webp`),
    path.join(sourceDir, `building_rubble_3x3_source_v${index}.webp`),
    path.join(SHEET_DIR, `building_rubble_3x3_source_v${index}.webp`),
    path.join(SHEET_DIR, `building_rubble_3x3_v${index}.webp`)
  ]
  for (const file of candidates) {
    try {
      await access(file)
      return file
    } catch { /* try next */ }
  }
  throw new Error(`Missing rubble variant ${index}`)
}

async function main() {
  const columns = GROUP_TILES
  const rows = GROUP_TILES * VARIANT_COUNT
  const sheetWidth = GROUP_PX
  const sheetHeight = VARIANT_COUNT * GROUP_PX + (VARIANT_COUNT - 1) * VARIANT_GAP_PX

  const composites = []
  const tiles = {}

  const cleanVariantBuffer = async (variantPath) => {
    const { data, info } = await sharp(variantPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 1) {
        data[i] = 0
        data[i + 1] = 0
        data[i + 2] = 0
        data[i + 3] = 0
      }
    }
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .webp({ quality: WEBP_QUALITY, alphaQuality: 100, effort: 6 })
      .toBuffer()
  }

  for (let variant = 0; variant < VARIANT_COUNT; variant++) {
    const variantPath = await loadVariant(variant + 1)
    const buffer = await cleanVariantBuffer(variantPath)
    const yBase = variant * (GROUP_PX + VARIANT_GAP_PX)
    composites.push({ input: buffer, left: 0, top: yBase })

    const rowBase = variant * GROUP_TILES
    for (let row = 0; row < GROUP_TILES; row++) {
      for (let col = 0; col < GROUP_TILES; col++) {
        const sheetRow = rowBase + row
        const x = col * TILE_PX
        const y = yBase + row * TILE_PX
        const groupLabel = `group_${variant + 10}`
        const key = `${col},${sheetRow}`
        tiles[key] = {
          tags: ['debris', 'building_rubble', groupLabel],
          rect: { x, y, width: TILE_PX, height: TILE_PX },
          col,
          row: sheetRow
        }
      }
    }
  }

  const sheetPath = path.join(SHEET_DIR, 'building_rubble_3x3.webp')
  const jsonPath = path.join(SHEET_DIR, 'building_rubble_3x3.json')

  await sharp({
    create: {
      width: sheetWidth,
      height: sheetHeight,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    }
  })
    .composite(composites)
    .webp({ quality: WEBP_QUALITY, alphaQuality: 100, effort: 6 })
    .toFile(sheetPath)

  const metadata = {
    schemaVersion: 1,
    sheetPath: 'images/map/sprite_sheets/building_rubble_3x3.webp',
    tileSize: TILE_PX,
    rowHeight: TILE_PX,
    borderWidth: 0,
    blendMode: 'alpha',
    tags: ['debris', 'building_rubble', 'group'],
    columns,
    rows,
    runtimeNormalization: {
      sourceTileSize: TILE_PX,
      targetTileSize: TILE_PX,
      scale: 1,
      requiresUpscale: false
    },
    tiles
  }

  await writeFile(jsonPath, `${JSON.stringify(metadata, null, 2)}\n`)
  console.log(`Wrote ${path.relative(ROOT, sheetPath)} (${VARIANT_COUNT} seam-free variants)`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
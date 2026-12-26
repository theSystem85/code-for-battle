#!/usr/bin/env node
/**
 * Pack five 192×192 building-rubble variants into building_rubble_3x3.webp + JSON metadata.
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
const SOURCE_TILE_PX = 64
const GROUP_PX = GROUP_TILES * SOURCE_TILE_PX
const SHEET_TILE_PX = 62
const ROW_HEIGHT = 64
const BORDER = 1
const WEBP_QUALITY = 85

async function loadVariant(index) {
  const candidates = [
    path.join(SHEET_DIR, `building_rubble_3x3_v${index}.webp`),
    path.join(SHEET_DIR, `building_rubble_3x3_source_v${index}.webp`)
  ]
  for (const file of candidates) {
    try {
      await access(file)
      return file
    } catch { /* try next */ }
  }
  throw new Error(`Missing rubble variant ${index} (expected one of ${candidates.join(', ')})`)
}

function tileRect(col, row) {
  const x = BORDER + col * (SHEET_TILE_PX + BORDER)
  const y = BORDER + row * ROW_HEIGHT
  return { x, y, width: SHEET_TILE_PX, height: SHEET_TILE_PX, col, row }
}

async function main() {
  const columns = GROUP_TILES
  const rows = GROUP_TILES * VARIANT_COUNT
  const sheetWidth = BORDER + columns * (SHEET_TILE_PX + BORDER)
  const sheetHeight = BORDER + rows * ROW_HEIGHT

  const composites = []
  const tiles = {}

  for (let variant = 0; variant < VARIANT_COUNT; variant++) {
    const variantPath = await loadVariant(variant + 1)
    const buffer = await readFile(variantPath)
    const source = sharp(buffer).ensureAlpha()
    const rowBase = variant * GROUP_TILES

    for (let row = 0; row < GROUP_TILES; row++) {
      for (let col = 0; col < GROUP_TILES; col++) {
        const extractLeft = col * SOURCE_TILE_PX
        const extractTop = row * SOURCE_TILE_PX
        const tileBuffer = await source
          .clone()
          .extract({ left: extractLeft, top: extractTop, width: SOURCE_TILE_PX, height: SOURCE_TILE_PX })
          .resize(SHEET_TILE_PX, SHEET_TILE_PX)
          .png()
          .toBuffer()

        const sheetCol = col
        const sheetRow = rowBase + row
        const { x, y, width, height } = tileRect(sheetCol, sheetRow)
        composites.push({ input: tileBuffer, left: x, top: y })
        const groupLabel = `group_${variant + 10}`
        const key = `${sheetCol},${sheetRow}`
        tiles[key] = {
          tags: ['debris', 'building_rubble', groupLabel],
          rect: { x, y, width, height },
          col: sheetCol,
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
    .webp({ quality: WEBP_QUALITY, alphaQuality: WEBP_QUALITY, effort: 6 })
    .toFile(sheetPath)

  const metadata = {
    schemaVersion: 1,
    sheetPath: 'images/map/sprite_sheets/building_rubble_3x3.webp',
    tileSize: 64,
    rowHeight: ROW_HEIGHT,
    borderWidth: BORDER,
    blendMode: 'black',
    blackKey: { cutoffBrightness: 8, softenBrightness: 24 },
    tags: ['debris', 'building_rubble', 'group'],
    columns,
    rows,
    runtimeNormalization: {
      sourceTileSize: SHEET_TILE_PX,
      targetTileSize: 64,
      scale: 64 / SHEET_TILE_PX,
      requiresUpscale: true
    },
    tiles
  }

  await writeFile(jsonPath, `${JSON.stringify(metadata, null, 2)}\n`)
  console.log(`Wrote ${path.relative(ROOT, sheetPath)} and metadata with ${VARIANT_COUNT} rubble variants`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
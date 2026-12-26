#!/usr/bin/env node
/**
 * Download completed Seedream raw PNGs and run process-damaged-building-raw.mjs.
 * Usage: node scripts/batch-ingest-seedream-damage-1419-qa.mjs <downloads.json>
 * downloads.json: { "oreRefinery": "https://...content.png", ... }
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { buildingImageMap } from '../src/buildingImageMap.js'
import { getBuildingDamagedImagePath } from '../src/buildingDamagedPaths.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const downloadsPath = process.argv[2]
if (!downloadsPath) {
  console.error('Usage: node scripts/batch-ingest-seedream-damage-1419-qa.mjs <downloads.json>')
  process.exit(1)
}

const downloads = JSON.parse(fs.readFileSync(downloadsPath, 'utf8'))
const rawDir = '/opt/cursor/artifacts/cfb-damage-art-1419-qa/raw-seedream/damaged'
fs.mkdirSync(rawDir, { recursive: true })

const results = []
for (const [key, url] of Object.entries(downloads)) {
  const intactRel = key === 'mineClearance'
    ? 'images/map/buildings/mineclearance_map.webp'
    : buildingImageMap[key]
  const damagedRel = getBuildingDamagedImagePath(key, buildingImageMap)
  if (!intactRel || !damagedRel || !url) {
    results.push({ key, status: 'skip', reason: 'missing path or url' })
    continue
  }
  const rawOut = path.join(rawDir, `${key}.png`)
  try {
    execFileSync('curl', ['-fsSL', url, '-o', rawOut], { stdio: 'pipe' })
    const out = execFileSync('node', [
      path.join(ROOT, 'scripts/process-damaged-building-raw.mjs'),
      key,
      rawOut,
      path.join(ROOT, 'public', intactRel),
      path.join(ROOT, 'public', damagedRel),
    ], { encoding: 'utf8' })
    results.push({ key, status: 'ok', detail: JSON.parse(out.trim()) })
  } catch (err) {
    results.push({ key, status: 'error', message: String(err.stderr || err.message) })
  }
}

console.log(JSON.stringify(results, null, 2))
const failed = results.filter(r => r.status !== 'ok')
process.exitCode = failed.length ? 1 : 0
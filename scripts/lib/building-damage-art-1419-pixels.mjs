/**
 * Pixel helpers for FEAT-8e783c762f2b449f95ed648f0e4ebc4b QA / repair.
 */
export function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function saturation(r, g, b) {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max < 1) return 0
  return (max - min) / max
}

/** Classic baked gray/white checkerboard outside silhouettes. */
export function isBakedCheckerPixel(r, g, b, x, y) {
  const lum = luminance(r, g, b)
  if (lum < 140 || lum > 252) return false
  const cell = ((x >> 4) + (y >> 4)) & 1
  const neutral = Math.abs(r - g) < 18 && Math.abs(g - b) < 18
  if (!neutral) return false
  if (cell === 0) return lum > 195
  return lum > 155 && lum < 215
}

export function isBakedWhiteHalo(r, g, b, a) {
  if (a < 12) return false
  return r > 228 && g > 228 && b > 228 && saturation(r, g, b) < 0.12
}

export function hashNoise(x, y, seed) {
  let h = (seed ^ (x * 374761393) ^ (y * 668265263)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/**
 * Repair damaged RGBA using intact silhouette; returns raw RGBA buffer.
 */
export function repairDamagedPixels(intactData, damagedData, width, height, options = {}) {
  const out = Buffer.alloc(width * height * 4)
  const holeNoise = options.holeSeed ?? 1419

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const ir = intactData[i]
      const ig = intactData[i + 1]
      const ib = intactData[i + 2]
      const ia = intactData[i + 3]

      let dr = damagedData[i]
      let dg = damagedData[i + 1]
      let db = damagedData[i + 2]
      let da = damagedData[i + 3]

      if (ia < 8) {
        out[i + 3] = 0
        continue
      }

      const backdrop =
        isBakedCheckerPixel(dr, dg, db, x, y) ||
        isBakedWhiteHalo(dr, dg, db, da) ||
        (isBakedWhiteHalo(dr, dg, db, 255) && ia < 40)

      if (backdrop || da < 10) {
        dr = ir
        dg = ig
        db = ib
        da = Math.min(ia, Math.round(ia * (0.35 + hashNoise(x, y, holeNoise) * 0.25)))
      } else if (isBakedWhiteHalo(dr, dg, db, da)) {
        dr = Math.round(ir * 0.22)
        dg = Math.round(ig * 0.18)
        db = Math.round(ib * 0.15)
        da = Math.min(da, ia)
      }

      const darken = 0.52 + hashNoise(x, y, holeNoise + 99) * 0.22
      dr = Math.min(255, Math.round(dr * darken))
      dg = Math.min(255, Math.round(dg * darken))
      db = Math.min(255, Math.round(db * darken))

      const alpha = Math.min(ia, da)
      out[i] = dr
      out[i + 1] = dg
      out[i + 2] = db
      out[i + 3] = alpha < 12 ? 0 : alpha
    }
  }
  return out
}

export function analyzeExteriorBakedPixels(data, width, height, intactAlpha) {
  let bakedChecker = 0
  let bakedWhite = 0
  let exteriorSamples = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const ia = intactAlpha[i + 3]
      if (ia > 24) continue
      const a = data[i + 3]
      if (a < 24) continue
      exteriorSamples++
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      if (isBakedCheckerPixel(r, g, b, x, y)) bakedChecker++
      if (isBakedWhiteHalo(r, g, b, a)) bakedWhite++
    }
  }
  return { bakedChecker, bakedWhite, exteriorSamples }
}

/** Detect 9 isolated high-energy blobs in a 3×3 rubble variant (grid crater pattern). */
/** Fraction of 3×3 corner sample areas that contain debris (opaque) pixels. */
export function rubbleFootprintCoverage(data, width, height, tile = Math.floor(width / 3)) {
  const points = [
    [Math.floor(tile * 0.5), Math.floor(tile * 0.5)],
    [Math.floor(tile * 2.5), Math.floor(tile * 0.5)],
    [Math.floor(tile * 0.5), Math.floor(tile * 2.5)],
    [Math.floor(tile * 2.5), Math.floor(tile * 2.5)],
    [Math.floor(width / 2), Math.floor(height / 2)],
    [Math.floor(tile * 0.5), Math.floor(tile * 1.5)],
    [Math.floor(tile * 2.5), Math.floor(tile * 1.5)],
    [Math.floor(tile * 1.5), Math.floor(tile * 0.5)],
    [Math.floor(tile * 1.5), Math.floor(tile * 2.5)]
  ]
  let covered = 0
  for (const [cx, cy] of points) {
    let mass = 0
    const r = Math.floor(tile * 0.2)
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue
        if (data[(y * width + x) * 4 + 3] > 48) mass++
      }
    }
    if (mass > 12) covered++
  }
  return { covered, total: points.length, ratio: covered / points.length }
}

export function rubbleNineSpotScore(data, width, height) {
  const tile = Math.floor(width / 3)
  const centers = []
  let totalOpaque = 0
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      let mass = 0
      const cx = tx * tile + Math.floor(tile / 2)
      const cy = ty * tile + Math.floor(tile / 2)
      const r = Math.floor(tile * 0.22)
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          if (x < 0 || y < 0 || x >= width || y >= height) continue
          const i = (y * width + x) * 4
          if (data[i + 3] > 40) mass++
        }
      }
      centers.push(mass)
      totalOpaque += mass
    }
  }
  const avg = totalOpaque / 9 || 1
  const peaks = centers.filter(m => m > avg * 1.35).length
  return { peaks, centers, avg }
}
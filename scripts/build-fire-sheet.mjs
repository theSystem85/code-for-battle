// Offline, periodic turbulent flame field. Runtime only samples the alpha atlas.
import sharp from 'sharp'
const w = 64, h = 128, columns = 8, rows = 4
const width = w * columns, height = h * rows
const pixels = Buffer.alloc(width * height * 4)
for (let frame = 0; frame < 32; frame++) {
  const phase = (frame % 16) / 16 * Math.PI * 2
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w * 2 - 1, v = 1 - (y + 0.5) / (h * 0.84)
    const turbulence = Math.sin(u * 11 + v * 13 - phase) * 0.13 + Math.sin(u * 23 - v * 21 + phase * 2) * 0.07 + Math.sin(u * 41 + v * 32 - phase * 3) * 0.035
    const i = (((frame >> 3) * h + y) * width + (frame % 8) * w + x) * 4
    if (frame < 16) {
      // Irregular, moving roots. Work is baked into the 16 atlas frames,
      // not recalculated during rendering. The curve is periodic in time.
      const root = 0.015 + 0.055 * u * u
        + 0.048 * Math.sin(u * 11 + phase)
        + 0.029 * Math.sin(u * 23 - phase * 2)
        + 0.015 * Math.sin(u * 39 + phase * 3)
      const flameV = (v - root) / (1 - root)
      const heat = Math.max(0, Math.min(1, (1 - Math.abs(u + Math.sin(flameV * 9 - phase) * flameV * 0.17) - flameV * 0.98 + turbulence) * 2.8))
      const side = Math.max(0, Math.min(1, (1 - Math.abs(u)) * 8))
      // Fine, drifting filaments extend the edge without producing an opaque
      // straight or serrated boundary. The transition is entirely offline.
      const fringe = Math.sin(u * 31 + v * 20 - phase * 2) * 0.45
        + Math.sin(u * 53 - v * 29 + phase * 3) * 0.30
        + Math.sin(u * 17 - v * 35 - phase) * 0.25
      const rootBlend = Math.max(0, Math.min(1, (flameV + 0.055 + fringe * 0.033) / 0.19))
      const rootAlpha = rootBlend * rootBlend * (3 - 2 * rootBlend)
      const flameAlpha = heat * side * rootAlpha * Math.max(0, Math.min(1, (1 - flameV) * 10)) * 225
      // The ground glow overlaps the root smoothly rather than starting on a
      // horizontal seam. A compact, irregular footprint fades in all directions.
      const glowShape = Math.max(0, 1 - (u * u * 1.08 + ((v - root + 0.045) / 0.21) ** 2))
      const bottomFade = Math.min(1, (h - y - 0.5) / 9) ** 2
      const glowAlpha = glowShape * glowShape * bottomFade * (83 + 14 * Math.sin(phase))
      const baseAlpha = glowAlpha * (1 - flameAlpha / 255)
      const alpha = flameAlpha + baseAlpha
      pixels[i] = 255
      pixels[i + 1] = alpha ? Math.round(((65 + heat * 180) * flameAlpha + 93 * baseAlpha) / alpha) : 0
      pixels[i + 2] = alpha ? Math.round(((12 + heat ** 4 * 170) * flameAlpha + 12 * baseAlpha) / alpha) : 0
      pixels[i + 3] = Math.round(alpha)
    } else {
      const density = Math.max(0, 1 - Math.abs(u + Math.sin(v * 12 - phase) * 0.18) / (0.25 + v * 0.7))
      pixels[i] = 65; pixels[i + 1] = 61; pixels[i + 2] = 58
      pixels[i + 3] = Math.round(density * Math.sin(Math.max(0, v) * Math.PI) ** 2 * (0.65 + turbulence) * 105)
    }
  }
}
await sharp(pixels, { raw: { width, height, channels: 4 } }).webp({ quality: 85 }).toFile('public/images/effects/64x128_8x4_fire.webp')

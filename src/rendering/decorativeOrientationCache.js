// A standalone, presentation-only cache for neutral directional icons.
const TAU = Math.PI * 2
const MAX_PIXEL_SIZE = 256
const DEFAULT_BYTE_LIMIT = 8 * 1024 * 1024

function makeCanvas(size) {
  if (typeof globalThis.OffscreenCanvas !== 'undefined') return new globalThis.OffscreenCanvas(size, size)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  return canvas
}

/** Find the nearest prebuilt orientation; zero uses the source's native pose. */
export function decorativeOrientationIndex(angle, angleCount) {
  if (!Number.isFinite(angle) || (angleCount !== 16 && angleCount !== 32)) return null
  const normalized = ((angle % TAU) + TAU) % TAU
  return Math.round(normalized / (TAU / angleCount)) % angleCount
}

/**
 * Prepare one bounded set of square canvases. The entire neutral source image
 * fits inside the rotated square at every angle. Reuse the returned cache for
 * draws, and dispose it explicitly when the presentation owner is replaced.
 * No global cache, per-draw raster creation, or render-time rotation.
 */
export function createDecorativeOrientationCache(source, {
  pixelSize = 64, angleCount = 16, byteLimit = DEFAULT_BYTE_LIMIT, createCanvas = makeCanvas
} = {}) {
  const width = source?.naturalWidth || source?.width
  const height = source?.naturalHeight || source?.height
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new TypeError('Expected a decoded decorative image')
  if (!Number.isInteger(pixelSize) || pixelSize < 8 || pixelSize > MAX_PIXEL_SIZE || (angleCount !== 16 && angleCount !== 32)) throw new RangeError('Unsupported orientation cache dimensions')
  const estimatedBytes = pixelSize * pixelSize * 4 * angleCount
  if (!Number.isFinite(byteLimit) || byteLimit < estimatedBytes || estimatedBytes > DEFAULT_BYTE_LIMIT) throw new RangeError('Decorative orientation cache exceeds its byte limit')
  const scale = (pixelSize - 2) / Math.hypot(width, height)
  const drawWidth = width * scale, drawHeight = height * scale
  const variants = []
  for (let index = 0; index < angleCount; index++) {
    const canvas = createCanvas(pixelSize)
    const ctx = canvas?.getContext('2d')
    if (!ctx || canvas.width !== pixelSize || canvas.height !== pixelSize) throw new TypeError('Expected a correctly sized 2D canvas')
    ctx.imageSmoothingEnabled = true
    ctx.save()
    try {
      ctx.translate(pixelSize / 2, pixelSize / 2)
      ctx.rotate(index * TAU / angleCount)
      ctx.drawImage(source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)
    } finally { ctx.restore() }
    variants.push(canvas)
  }
  return Object.freeze({
    angleCount,
    pixelSize,
    estimatedBytes,
    draw(ctx, angle, centerX, centerY, displaySize = pixelSize) {
      const index = decorativeOrientationIndex(angle, angleCount)
      const variant = index === null ? null : variants[index]
      if (!variant || !Number.isFinite(centerX) || !Number.isFinite(centerY) || !Number.isFinite(displaySize) || displaySize <= 0) return false
      ctx.drawImage(variant, centerX - displaySize / 2, centerY - displaySize / 2, displaySize, displaySize)
      return true
    },
    dispose() { variants.length = 0 }
  })
}

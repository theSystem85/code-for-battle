// iPhone 13 Pro Max is 428×926 CSS pixels at devicePixelRatio 3. WebKit drops
// every canvas backing store once their combined pixels cross its total canvas
// memory limit (the console warning is "Total canvas memory use exceeds the
// maximum limit") and the tab is then a candidate for jetsam. Three full-screen
// game canvases at that DPR are already ~43 MB before terrain pages, glow
// caches and track marks. Capping iOS backing stores at 2× keeps the same three
// canvases near 19 MB and leaves room for the shoreline pages.

// FEAT-8e783c762f2b449f95ed648f0e4ebc4b: damaged building layers raise DPR3 sprite planning by 8 MiB.
export const IOS_CANVAS_MEMORY_LIMIT_BYTES = 232 * 1024 * 1024
export const IOS_MAX_CANVAS_PIXEL_RATIO = 2
export const IOS_TERRAIN_RESIDENT_BUDGET_BYTES = 96 * 1024 * 1024

// IMP-1b420c56e7814d0baaba1aaed99ec94d — The terrain cap is unchanged. A single native-resolution entity/UI overlay
// can fit when checked against the actual viewport and a conservative budget.
// Keep room for the previous 2× sprite registry during swaps and other canvas
// caches; this is a planning bound, not a physical WebKit memory guarantee.
// FEAT-8e783c762f2b449f95ed648f0e4ebc4b: +30 damaged building prepared layers (~4 MiB at DPR 3 estimate).
export const IOS_DPR3_SPRITE_ALLOWANCE_BYTES = 52 * 1024 * 1024
export const IOS_DPR3_TERRAIN_STAGING_ALLOWANCE_BYTES = 5 * 1024 * 1024
export const IOS_DPR3_OTHER_RESERVE_BYTES = 48 * 1024 * 1024

export function iosOverlayPixelRatio(rawRatio, cssWidth, cssHeight, terrainRatio, nav = globalThis.navigator) {
  const capped = Math.max(1, Math.min(rawRatio, IOS_MAX_CANVAS_PIXEL_RATIO))
  if (rawRatio < 3 || isLowMemoryDevice(nav) ||
      !Number.isFinite(cssWidth) || !Number.isFinite(cssHeight) ||
      cssWidth <= 0 || cssHeight <= 0) return capped
  const pixels = (ratio) => Math.round(cssWidth * ratio) * Math.round(cssHeight * ratio) * 4
  const projected = IOS_TERRAIN_RESIDENT_BUDGET_BYTES + IOS_DPR3_TERRAIN_STAGING_ALLOWANCE_BYTES +
    IOS_DPR3_SPRITE_ALLOWANCE_BYTES + IOS_DPR3_OTHER_RESERVE_BYTES +
    // Budget both terrain stores at least at the normal cap so adaptive
    // terrain changes cannot repeatedly switch the overlay tier.
    pixels(Math.max(IOS_MAX_CANVAS_PIXEL_RATIO, terrainRatio || IOS_MAX_CANVAS_PIXEL_RATIO)) * 2 +
    pixels(3)
  return projected <= IOS_CANVAS_MEMORY_LIMIT_BYTES ? 3 : capped
}

export function isIosWebKit(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || '')
  const platform = String(nav?.platform || '')
  const touch = Number(nav?.maxTouchPoints) || 0
  if (/iPhone|iPad|iPod/i.test(ua)) return true
  return platform === 'MacIntel' && touch > 1
}

export function chunkCanvasBytes(logicalPixels, density) {
  const edge = Math.ceil(logicalPixels * Math.max(1, density || 1))
  return edge * edge * 4
}

export const IOS_ORGANIC_CACHE_MAX_BYTES = 768 * 1024
// Three preallocated pools also consume native contexts outside the pixel budget.
export const IOS_ORGANIC_CACHE_MAX_ENTRIES = 32
export const LOW_MEMORY_ORGANIC_CACHE_MAX_BYTES = 512 * 1024
export const LOW_MEMORY_ORGANIC_CACHE_MAX_ENTRIES = 16

export function isLowMemoryDevice(nav = globalThis.navigator) {
  const deviceMemory = Number(nav?.deviceMemory)
  return Number.isFinite(deviceMemory) && deviceMemory > 0 && deviceMemory <= 4
}

export function organicTerrainCacheLimits(nav = globalThis.navigator) {
  if (!isIosWebKit(nav)) {
    return { maxEntries: 512, maxBytes: 2 * 1024 * 1024 }
  }
  const lowMemory = isLowMemoryDevice(nav)
  return {
    maxEntries: lowMemory ? LOW_MEMORY_ORGANIC_CACHE_MAX_ENTRIES : IOS_ORGANIC_CACHE_MAX_ENTRIES,
    maxBytes: lowMemory ? LOW_MEMORY_ORGANIC_CACHE_MAX_BYTES : IOS_ORGANIC_CACHE_MAX_BYTES
  }
}

export function terrainCacheLimits({
  logicalChunkPixels,
  density = 1,
  maxCachedChunks,
  ios = false
}) {
  const pageBytes = chunkCanvasBytes(logicalChunkPixels, density)
  if (!ios) {
    return {
      residentBytes: pageBytes * maxCachedChunks * 2,
      stagingBytes: pageBytes,
      maxCachedChunks
    }
  }
  const layers = 2
  const affordable = Math.max(4, Math.floor(IOS_TERRAIN_RESIDENT_BUDGET_BYTES / (pageBytes * layers)))
  const cappedChunks = Math.min(maxCachedChunks, affordable)
  return {
    residentBytes: pageBytes * cappedChunks * layers,
    stagingBytes: pageBytes,
    maxCachedChunks: cappedChunks
  }
}

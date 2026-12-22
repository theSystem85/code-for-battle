// Final composition in a dedicated OffscreenCanvas worker. Terrain art currently
// depends on DOM-backed shared image assets; draw only small clipped patches with
// the existing renderer in idle slices, never clone the full terrain atlas.
const BLOCK = 8
const HALO = 2
const IDLE_TIMEOUT = 250
const MIN_IDLE_MS = 4
const MAX_EDGE = 1024

export function satellitePatches(gridWidth, gridHeight, width, height) {
  function* patches() {
    for (let y = 0; y < gridHeight; y += BLOCK) {
      for (let x = 0; x < gridWidth; x += BLOCK) {
        const endX = Math.min(gridWidth, x + BLOCK), endY = Math.min(gridHeight, y + BLOCK)
        const left = Math.round(x * width / gridWidth), top = Math.round(y * height / gridHeight)
        const right = Math.round(endX * width / gridWidth), bottom = Math.round(endY * height / gridHeight)
        if (right <= left || bottom <= top) continue
        yield {
          left, top, width: right - left, height: bottom - top,
          startX: Math.max(0, x - HALO), startY: Math.max(0, y - HALO),
          endX: Math.min(gridWidth, endX + HALO), endY: Math.min(gridHeight, endY + HALO)
        }
      }
    }
  }
  return patches()
}

function nextIdle(callback) {
  // requestIdleCallback is missing on some Safari versions. A frame boundary
  // then a timer allows the interactive UI to paint before the next patch.
  if (typeof globalThis.requestIdleCallback === 'function') {
    let id
    const run = deadline => {
      if (!deadline.didTimeout && deadline.timeRemaining() < MIN_IDLE_MS) id = globalThis.requestIdleCallback(run, { timeout: IDLE_TIMEOUT })
      else callback()
    }
    id = globalThis.requestIdleCallback(run, { timeout: IDLE_TIMEOUT })
    return () => globalThis.cancelIdleCallback?.(id)
  }
  let timer
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    timer = setTimeout(callback, 0)
    return () => clearTimeout(timer)
  }
  const frame = requestAnimationFrame(() => { timer = setTimeout(callback, 0) })
  return () => { globalThis.cancelAnimationFrame?.(frame); clearTimeout(timer) }
}

function createSatelliteWorker() {
  const { Worker } = globalThis
  return new Worker(new URL('./satelliteMinimap.worker.js', import.meta.url), { type: 'module' })
}

export function startSatellitePreparation({ grid, width, height, renderPatch, publish, onError = () => {}, schedule = nextIdle,
  makeCanvas = () => document.createElement('canvas'), makeWorker = createSatelliteWorker,
  workerSupported = typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function',
  bitmapFactory = (canvas, patch) => globalThis.createImageBitmap(canvas, patch.left, patch.top, patch.width, patch.height) }) {
  width = Math.max(1, Math.min(MAX_EDGE, width))
  height = Math.max(1, Math.min(MAX_EDGE, height))
  let stopped = false, worker, output, outputCtx, patchCanvas, cancelIdle, timeout
  let pending = false, patches = satellitePatches(grid[0].length, grid.length, width, height)
  const release = () => {
    worker?.terminate()
    worker = null
    clearTimeout(timeout)
    cancelIdle?.()
    if (patchCanvas) patchCanvas.width = patchCanvas.height = 1
  }
  const stop = () => {
    stopped = true
    release()
    if (output) output.width = output.height = 1
  }
  const fail = error => {
    stop()
    onError(error)
  }
  const post = (message, transfer) => {
    worker.postMessage(message, transfer || [])
    clearTimeout(timeout)
    timeout = setTimeout(fallback, 5000)
  }
  const ready = bitmap => {
    if (stopped) { bitmap?.close?.(); return }
    stopped = true
    release()
    publish(bitmap)
  }
  function fallback() {
    if (stopped) return
    worker?.terminate()
    worker = null
    clearTimeout(timeout)
    cancelIdle?.()
    pending = false
    try {
      output = makeCanvas()
      output.width = width
      output.height = height
      outputCtx = output.getContext('2d')
      if (!outputCtx) throw new Error('Canvas unavailable')
      patches = satellitePatches(grid[0].length, grid.length, width, height)
      queue()
    } catch (error) { fail(error) }
  }
  function queue() {
    if (stopped || pending) return
    pending = true
    cancelIdle = schedule(async() => {
      pending = false
      if (stopped) return
      const next = patches.next()
      if (next.done) {
        if (worker) post({ type: 'finish' })
        else ready(output)
        return
      }
      const patch = next.value
      try {
        if (worker && !patchCanvas) {
          patchCanvas = makeCanvas()
          patchCanvas.width = width
          patchCanvas.height = height
        }
        const ctx = worker ? patchCanvas.getContext('2d') : outputCtx
        if (!ctx) throw new Error('Canvas unavailable')
        const measured = globalThis.__RECORD_BOOT_TIMING === true
        const start = measured ? performance.now() : 0
        renderPatch(ctx, patch, width, height)
        if (measured) performance.measure('satellite-patch', { start, end: performance.now() })
        if (worker) {
          const activeWorker = worker
          const bitmap = await bitmapFactory(patchCanvas, patch)
          if (stopped || worker !== activeWorker) { bitmap.close?.(); return }
          try { post({ type: 'patch', bitmap, x: patch.left, y: patch.top }, [bitmap]) } catch (error) { bitmap.close?.(); throw error }
        } else {
          queue()
        }
      } catch (error) {
        if (worker) fallback()
        else fail(error)
      }
    })
  }
  // Start after paint, including worker setup. No synchronous rasterization.
  cancelIdle = schedule(() => {
    if (stopped) return
    if (!workerSupported) { fallback(); return }
    try {
      worker = makeWorker()
      const activeWorker = worker
      worker.onmessage = ({ data }) => {
        if (stopped || worker !== activeWorker) { data.bitmap?.close?.(); return }
        clearTimeout(timeout)
        if (data.type === 'ready') queue()
        else if (data.type === 'complete') ready(data.bitmap)
        else fallback()
      }
      worker.onerror = event => { event.preventDefault?.(); if (worker === activeWorker) fallback() }
      worker.onmessageerror = () => { if (worker === activeWorker) fallback() }
      post({ type: 'start', width, height })
    } catch { fallback() }
  })
  return stop
}

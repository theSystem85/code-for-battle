let canvas, ctx
globalThis.onmessage = ({ data }) => {
  try {
    if (data.type === 'start') {
      canvas = new globalThis.OffscreenCanvas(data.width, data.height)
      ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas unavailable')
      globalThis.postMessage({ type: 'ready' })
    } else if (data.type === 'patch') {
      try { ctx.drawImage(data.bitmap, data.x, data.y) } finally { data.bitmap.close() }
      globalThis.postMessage({ type: 'ready' })
    } else if (data.type === 'finish') {
      const bitmap = canvas.transferToImageBitmap()
      globalThis.postMessage({ type: 'complete', bitmap }, [bitmap])
    }
  } catch {
    data.bitmap?.close()
    globalThis.postMessage({ type: 'failed' })
  }
}

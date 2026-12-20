// Fixed blade vectors in sprite space; render-only, with no simulation writes.
const D = Math.SQRT1_2
const PHASES = [[1, 0], [D, D], [0, 1], [-D, D]]
const FRAME_MS = 50
const ROTORS = {
  scoutQuadcopter: [0.315, 0.305],
  supplyQuadcopter: [0.305, 0.26],
  strikeQuadcopter: [0.315, 0.28]
}

export function drawQuadcopterRotors(ctx, type, width, height, simulationTime) {
  const anchors = ROTORS[type]
  if (!anchors || !(width > 0) || !(height > 0)) return

  const phase = Math.floor(Math.max(0, simulationTime) / FRAME_MS) & 3
  const blade = Math.min(width, height) * 0.089
  const offsetX = width * anchors[0]
  const offsetY = height * anchors[1]
  ctx.save()
  ctx.strokeStyle = 'rgba(220, 226, 224, 0.55)'
  ctx.lineWidth = Math.max(0.55, blade * 0.56)
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let row = -1; row <= 1; row += 2) {
    for (let column = -1; column <= 1; column += 2) {
      const [vx, vy] = PHASES[(row === column ? phase : -phase) & 3]
      const x = column * offsetX
      const y = row * offsetY
      ctx.moveTo(x - vx * blade, y - vy * blade)
      ctx.lineTo(x + vx * blade, y + vy * blade)
    }
  }
  ctx.stroke()
  ctx.restore()
}

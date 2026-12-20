export function strokeFoam(ctx, thickness, strength) {
  const opacity = ctx.globalAlpha
  ctx.globalAlpha = opacity * strength
  ctx.lineWidth = thickness + 1.5
  ctx.strokeStyle = '#54c4ce66'
  ctx.stroke()
  ctx.lineWidth = thickness
  ctx.strokeStyle = '#edffff'
  ctx.stroke()
  ctx.globalAlpha = opacity
}

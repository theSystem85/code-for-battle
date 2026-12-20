const previews = new WeakMap()

export function setHangarStreetPreview(state, x, y, plan) {
  previews.set(state, { ...plan, grid: state.mapGrid, x, y })
}

export function getHangarStreetPreview(state, x, y) {
  const preview = previews.get(state)
  if (preview?.grid === state.mapGrid && preview.x === x && preview.y === y) return preview
  return null
}

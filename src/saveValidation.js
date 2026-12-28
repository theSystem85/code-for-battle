import { GAME_STATE_SCHEMA_VERSION } from './gameStateSchema.js'

export function checkDimension(value) {
  if (!Number.isInteger(value) || value < 1 || value > 1024) throw new RangeError('Invalid map size')
}

function checkTree(value, depth = 0) {
  if (depth > 128) throw new RangeError('Excessive nesting')
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (key === '__proto__') throw new Error('Invalid save key')
      checkTree(value[key], depth + 1)
    }
  }
}

export function validateSaveState(input) {
  const state = typeof input === 'string' ? JSON.parse(input) : input
  const game = state?.gameState
  if (!game || typeof game !== 'object' || Array.isArray(game)) throw new Error('Invalid game state')
  const version = state.schemaVersion ?? 1
  if (!Number.isInteger(version) || version < 1 || version > GAME_STATE_SCHEMA_VERSION) throw new Error('Unsupported schema')
  for (const dimension of [game.mapTilesX, game.mapTilesY]) {
    if (dimension != null) checkDimension(dimension)
  }
  for (const grid of [state.mapTileState, state.mapGridTypes]) {
    if (grid == null) continue
    if (!Array.isArray(grid)) throw new Error('Invalid map')
    if (!grid.length) continue
    checkDimension(grid.length)
    checkDimension(grid[0]?.length)
    if (grid.some(row => !Array.isArray(row) || row.length !== grid[0].length)) throw new Error('Invalid map row')
  }
  checkTree(state)
  return state
}

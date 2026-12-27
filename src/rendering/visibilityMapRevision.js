const VISIBILITY_STATE = Symbol('visibilityMapRevisionState')
const VISIBILITY_WATCHER_INSTALLED = Symbol('visibilityMapRevisionWatcherInstalled')
const CELL_HASH_SEEDS = Object.freeze([0x45d9f3b, 0x119de1f3, 0x344b5409, 0x27d4eb2d])

function getCellToken(index, channel) {
  let value = Math.imul(index + 1, CELL_HASH_SEEDS[channel])
  value ^= value >>> 16
  value = Math.imul(value, 0x45d9f3b)
  return (value ^ (value >>> 16)) >>> 0
}

export function installVisibilityMapRevisionWatchers(visibilityMap) {
  if (!Array.isArray(visibilityMap) || visibilityMap.length === 0) return null
  const existingState = visibilityMap[VISIBILITY_STATE]
  if (existingState) return existingState

  const state = { hashA: 0, hashB: 0, dirtyTiles: [], dirtyMark: null }
  let cellIndex = 0
  for (let y = 0; y < visibilityMap.length; y++) {
    const row = visibilityMap[y]
    if (!Array.isArray(row)) continue
    for (let x = 0; x < row.length; x++, cellIndex++) {
      const cell = row[x]
      if (!cell || cell[VISIBILITY_WATCHER_INSTALLED]) continue
      const watchedIndex = cellIndex

      let discoveredValue = cell.discovered
      const discoveredTokenA = getCellToken(cellIndex, 0)
      const discoveredTokenB = getCellToken(cellIndex, 2)
      if (discoveredValue) {
        state.hashA = (state.hashA ^ discoveredTokenA) >>> 0
        state.hashB = (state.hashB ^ discoveredTokenB) >>> 0
      }
      Object.defineProperty(cell, 'discovered', {
        get() {
          return discoveredValue
        },
        set(newValue) {
          if (Boolean(discoveredValue) !== Boolean(newValue)) {
            state.hashA = (state.hashA ^ discoveredTokenA) >>> 0
            state.hashB = (state.hashB ^ discoveredTokenB) >>> 0
            markDirtyTile(state, watchedIndex)
          }
          discoveredValue = newValue
        },
        configurable: true,
        enumerable: true
      })

      let visibleValue = cell.visible
      const visibleTokenA = getCellToken(cellIndex, 1)
      const visibleTokenB = getCellToken(cellIndex, 3)
      if (visibleValue) {
        state.hashA = (state.hashA ^ visibleTokenA) >>> 0
        state.hashB = (state.hashB ^ visibleTokenB) >>> 0
      }
      Object.defineProperty(cell, 'visible', {
        get() {
          return visibleValue
        },
        set(newValue) {
          if (Boolean(visibleValue) !== Boolean(newValue)) {
            state.hashA = (state.hashA ^ visibleTokenA) >>> 0
            state.hashB = (state.hashB ^ visibleTokenB) >>> 0
            markDirtyTile(state, watchedIndex)
          }
          visibleValue = newValue
        },
        configurable: true,
        enumerable: true
      })

      cell[VISIBILITY_WATCHER_INSTALLED] = true
    }
  }
  state.dirtyMark = new Uint8Array(cellIndex)
  visibilityMap[VISIBILITY_STATE] = state
  return state
}

function markDirtyTile(state, index) {
  if (!state.dirtyMark || state.dirtyMark[index]) return
  state.dirtyMark[index] = 1
  state.dirtyTiles.push(index)
}

export function consumeVisibilityDirtyTiles(state, dest = null) {
  if (!state?.dirtyTiles?.length) return null
  const source = state.dirtyTiles
  const tiles = dest || source.slice()
  if (dest) {
    dest.length = source.length
    for (let i = 0; i < source.length; i++) dest[i] = source[i]
  }
  source.length = 0
  state.dirtyMark.fill(0)
  return tiles
}

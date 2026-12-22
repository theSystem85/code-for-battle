export const pathCache = new Map()

let pathCacheRevision = 0

export function getPathCacheRevision() { return pathCacheRevision }

export function clearPathCache() {
  pathCache.clear()
  pathCacheRevision++
}

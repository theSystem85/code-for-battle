import { describe, expect, it, vi } from 'vitest'
import { touchesReliefEdge } from '../../src/game/landRelief.js'
import { buildDecorationLayout, buildDecorationPools, getValidDecorationCell, reliefDecorationBounds } from '../../src/rendering/decorationLayout.js'
import { OrganicTerrain, terrainHash } from '../../src/rendering/organicTerrain.js'
import { MapRenderer } from '../../src/rendering/mapRenderer.js'

const terrain = (width, height, levelAt = () => 0) => Array.from({ length: height }, (_, y) =>
  Array.from({ length: width }, (_, x) => ({ type: 'land', biome: 'grass', landLevel: levelAt(x, y) })))
const group = (name, width, height, tags = ['decorative', 'grass']) => ({
  groupLabel: name, width, height, tagSet: new Set(tags),
  tilesByOffset: Object.fromEntries(Array.from({ length: width * height }, (_, index) =>
    [`${index % width},${Math.floor(index / width)}`, { tags }]))
})
const coordinate = (i, width) => [i % width, Math.floor(i / width)]

describe('Decoration placement on the continuous relief surface', () => {
  it('[U99820] excludes both sides of the actual 5x5 relief-shading seam, including a diagonal', () => {
    const grid = terrain(16, 16, (x, y) => x >= 5 && x <= 12 && y >= 5 && y <= 12 ? 2 : 0)
    expect(touchesReliefEdge(grid, 4, 8)).toBe(true)
    expect(touchesReliefEdge(grid, 6, 8)).toBe(true)
    expect(touchesReliefEdge(grid, 3, 3)).toBe(true)
    expect(touchesReliefEdge(grid, 2, 2)).toBe(false)
    expect(touchesReliefEdge(grid, 8, 8)).toBe(false)
    grid[8][8].landLevel = -2
    expect(touchesReliefEdge(grid, 10, 10)).toBe(true)
  })

  it.each([false, true])('[U99821] excludes all covered cells and preserves flat raised and depressed interiors (natural=%s)', natural => {
    const grid = terrain(84, 48, x => x >= 28 && x < 56 ? -2 : x >= 56 ? 3 : 0)
    const pools = buildDecorationPools([
      group('small', 1, 1),
      group('wide', 4, 3),
      ...(natural ? [group('detail', 2, 2, ['ground_detail', 'grass'])] : [])
    ])
    const options = { placementRules: natural, groundDetailCount: 400, salt: 331 }
    const layout = buildDecorationLayout(grid, pools, options)
    const levels = new Set()
    for (const cells of [layout.cells, layout.groundDetails || []]) {
      for (let i = 0; i < cells.length; i++) {
        if (!cells[i]) continue
        const [x, y] = coordinate(i, layout.width)
        expect(touchesReliefEdge(grid, x, y)).toBe(false)
        expect(getValidDecorationCell(layout, grid, x, y, 'grass', cells === layout.groundDetails)).toBe(cells[i])
        levels.add(grid[y][x].landLevel)
      }
    }
    expect(levels).toEqual(new Set([0, -2, 3]))
    expect(layout.placements.length).toBeGreaterThan(0)
    if (natural) expect(layout.groundDetails.some(Boolean)).toBe(true)
  })

  it('[U99822] rejects the entire multi-tile decoration after an adjacent edit and restores it on undo', () => {
    const grid = terrain(32, 24)
    const asset = group('wide', 8, 2)
    const layout = { width: 32, height: 24, cells: new Array(32 * 24).fill(null), groundDetails: [] }
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 8; dx++) {
      layout.cells[(8 + dy) * 32 + 13 + dx] = {
        group: asset, anchorX: 13, anchorY: 8, biome: 'grass', offsetX: dx, offsetY: dy
      }
    }
    expect(getValidDecorationCell(layout, grid, 13, 8)).toBeTruthy()
    grid[10][21].landLevel = -1
    expect(getValidDecorationCell(layout, grid, 13, 8)).toBeNull()
    expect(getValidDecorationCell(layout, grid, 20, 9)).toBeNull()
    // The change is in page 1, but the leftmost section of the prop belongs
    // to page 0. Both must be invalidated.
    expect(reliefDecorationBounds(layout, [{ x: 21, y: 10 }], 32, 24)).toEqual({
      left: 13, top: 8, right: 24, bottom: 13
    })
    grid[10][21].landLevel = 0
    expect(getValidDecorationCell(layout, grid, 13, 8)).toBeTruthy()
  })

  it('[U99823] suppresses fallback organic decoration at both raised and lowered edges', () => {
    const grid = terrain(20, 20)
    const renderer = Object.create(OrganicTerrain.prototype)
    renderer.details = {}
    const drawImage = vi.fn()
    let x, y
    for (let i = 3; i < 17 && x == null; i++) for (let j = 3; j < 17; j++) {
      if (terrainHash(i, j, 91) % 19 === 0) { x = i; y = j; break }
    }
    expect(x).toBeDefined()
    renderer.drawDecoration({ drawImage }, grid, x, y, 0, 0, 32, null)
    expect(drawImage).toHaveBeenCalledOnce()
    for (const level of [-2, 3]) {
      drawImage.mockClear()
      grid[y + 2][x + 2].landLevel = level
      renderer.drawDecoration({ drawImage }, grid, x, y, 0, 0, 32, null)
      expect(drawImage).not.toHaveBeenCalled()
    }
  })

  it('[U99824] never draws stale cached decorative pixels after a layout geometry revision', () => {
    const renderer = Object.create(MapRenderer.prototype)
    renderer.queueDecorativeChunk = vi.fn()
    const ctx = { save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), globalAlpha: 1 }
    const chunk = { decorativeCanvas: {}, decorativeLayoutRevision: 7, revisionSnapshot: { layout: 8 } }
    expect(renderer.drawPreparedDecorations(ctx, chunk, [], true, 0, 0, 0, false)).toBe(false)
    expect(ctx.drawImage).not.toHaveBeenCalled()
    expect(renderer.queueDecorativeChunk).toHaveBeenCalledOnce()
    chunk.decorativeLayoutRevision = 8
    expect(renderer.drawPreparedDecorations(ctx, chunk, [], true, 0, 0, 0, false)).toBe(true)
    expect(ctx.drawImage).toHaveBeenCalledWith(chunk.decorativeCanvas, 0, 0)
  })
})

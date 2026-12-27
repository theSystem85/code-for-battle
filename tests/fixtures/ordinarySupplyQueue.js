import { initSpatialQuadtree, rebuildSpatialQuadtree } from '../../src/game/spatialQuadtree.js'
import { updateUnitMovement } from '../../src/game/unitMovement.js'
import { gameState } from '../../src/gameState.js'
import { units } from '../../src/main.js'
import { productionQueue } from '../../src/productionQueue.js'
import { createUnit, unitCosts, buildOccupancyMap } from '../../src/units.js'
import { TILE_SIZE } from '../../src/config.js'
import { getShipyardLaunchTile, getNavalHullDimensions } from '../../src/utils/navalUtils.js'
import { ORDINARY_DELIVERY_GAP } from '../../src/game/ordinaryShipyardDeliveryPlan.js'

export function delivery() {
  const owner = 'player1'
  const yard = {
    id: 'yard',
    type: 'shipyard',
    owner,
    x: 12,
    y: 10,
    width: 5,
    height: 5,
    health: 100,
    constructionFinished: true
  }
  const grid = Array.from({ length: 34 }, (_, y) =>
    Array.from({ length: 34 }, () => ({ type: y >= 12 ? 'water' : 'land' }))
  )
  for (let y = 10; y < 15; y++) for (let x = 12; x < 17; x++) grid[y][x].building = yard
  const type = 'supplyShip'
  const cost = unitCosts[type]
  const lane = productionQueue.unitQueues.naval
  units.length = 0
  Object.assign(gameState, {
    humanPlayer: owner,
    units,
    mapGrid: grid,
    buildings: [yard, { owner, type: 'hospital', health: 100 }],
    unitWrecks: [],
    gamePaused: false,
    simulationTime: 1,
    money: cost * 10,
    occupancyMap: buildOccupancyMap([], grid)
  })
  const launch = getShipyardLaunchTile(yard, grid)
  const idle = createUnit(yard, type, launch.x, launch.y, { id: 'idle' })
  units.push(idle)
  function start(rallyPoint = null) {
    lane.unitItems.push({ type, button: document.createElement('button'), rallyPoint })
    lane.startNextUnitProduction()
  }
  function tick(ms) {
    gameState.simulationTime += ms
    lane.updateProgress(gameState.simulationTime)
  }
  start()
  const parking = idle.moveTarget
  tick(lane.currentUnit.duration + 1)
  const first = units[1]
  const minimum = getNavalHullDimensions(type).length + ORDINARY_DELIVERY_GAP
  const spaced =
    !!parking &&
    Math.hypot(first.x - idle.x, first.y - idle.y) >= minimum &&
    Math.hypot(first.x - parking.x * TILE_SIZE, first.y - parking.y * TILE_SIZE) >= minimum
  start()
  // Fill the service area with physical obstacles while keeping the water legal.
  for (let y = 12; y <= 17; y++) {
    for (let x = 9; x <= 19; x++) {
      gameState.unitWrecks.push({ x: x * TILE_SIZE, y: y * TILE_SIZE, health: 100 })
    }
  }
  tick(lane.currentUnit.duration + 1)
  tick(600)
  const held =
    lane.unitItems.length === 1 &&
    lane.currentUnit?.progress === 1 &&
    lane.unitPaid === cost &&
    gameState.money === 8 * cost &&
    units.length === 2
  gameState.unitWrecks = []
  tick(600)
  const released =
    units.length === 3 &&
    !lane.currentUnit &&
    !lane.unitItems.length &&
    gameState.money === 8 * cost &&
    Math.hypot(units[2].x - first.x, units[2].y - first.y) >= minimum
  initSpatialQuadtree(34 * TILE_SIZE, 34 * TILE_SIZE)
  for (let i = 0; i < 2000 && idle.path.length; i++) {
    gameState.simulationTime += 1000 / 60
    rebuildSpatialQuadtree(units)
    updateUnitMovement(units, grid, gameState.occupancyMap, gameState, gameState.simulationTime)
  }
  const parked = !idle.path.length && idle.tileX === parking.x && idle.tileY === parking.y
  if (!parked) throw Error(JSON.stringify({ parking, x: idle.tileX, y: idle.tileY, path: idle.path }))
  units.length = 0
  start({ x: 14, y: 25 })
  tick(lane.currentUnit.duration + 1)
  return { spaced, held, released, rally: units[0]?.moveTarget }
}

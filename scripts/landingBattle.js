// IMP-5251b068f84348fc9bd684299c141d00
// Import through Vite from Playwright. No registration in the game's missions.
import { demoSave } from '../src/missions/mission_demo.js'
import {
  TILE_SIZE,
  UNIT_PROPERTIES,
  setUnitShadowOffset,
  setUnitShadowOpacity,
  setWaterEffectZoom,
  setWaterEffectSaturation,
  setWaterEffectStrength
} from '../src/config.js'
import { assignMapBiomes } from '../src/game/mapBiomes.js'
import { bullets } from '../src/game/gameOrchestrator.js'
import { bridges } from '../src/game/bridgeRoads.js'
import { loadGameFromState } from '../src/saveGame.js'
import { createImpactVisual } from '../src/rendering/vfx/impactVfx.js'

import { preloadF35Images } from '../src/rendering/f35ImageRenderer.js'
import { preloadF22Images } from '../src/rendering/f22ImageRenderer.js'
import { preloadRemainingPreparedSprites } from '../src/rendering/prepared/preparedSpritePipeline.js'

const origin = 48
const at = (x, y) => ({ x: origin + x, y: origin + y })
const center = (n) => (origin + n + 0.5) * TILE_SIZE

export function battleSave() {
  const save = JSON.parse(demoSave.state)
  Object.assign(save.gameState, {
    shadowOfWarEnabled: false,
    mapSnowOnPlateaus: true,
    activeSpriteSheetBiomeTag: 'mixed',
    mapBiomeWeights: { grass: 85, soil: 15, snow: 0, sand: 1 },
    mapShorelineWidth: 2
  })
  const grid = save.mapTileState
  save.orePositions = []
  for (let j = 0; j < grid.length; j++)
    for (let i = 0; i < grid[j].length; i++) {
      const x = i - origin,
        y = j - origin
      const oval = (cx, cy, w, h) =>
        ((x - cx) / w) ** 2 + ((y - cy) / h) ** 2 < 1 + 0.12 * Math.sin(x * 2 + y)
      const river =
        Math.abs(x - 2 - Math.sin(y * 0.31) * Math.min(4, Math.max(0, Math.abs(y) - 6) * 0.55)) <= 2
      const water = river || oval(4, 14, 13, 7.6) || oval(-4, 17, 9, 6)
      const rock = oval(-13, -15, 10, 6) || oval(13, -14, 7, 6) || oval(22, 12, 5, 6) || oval(-22, 16, 6, 6)
      const road =
        ([-5, -4, 4, 5].includes(y) && Math.abs(x) < 46) || ([16, -16].includes(x) && Math.abs(y) < 6)
      const tile = (grid[j][i] = { type: road ? 'street' : water ? 'water' : rock ? 'rock' : 'land' })
      if (
        (i * 3 + j * 5) % 7 > 1 &&
        tile.type === 'land' &&
        (oval(-14, 10, 4, 2.4) || oval(15, -7, 4, 1.8) || oval(-22, -7, 4, 2))
      ) {
        tile.ore = true
        tile.oreDensity = 1 + ((i * 3 + j) % 5)
        save.orePositions.push(at(x, y))
      }
    }
  assignMapBiomes(grid, 718, save.gameState)
  save.mapGridTypes = grid.map((row) => row.map((tile) => tile.type))
  save.riverBridges = [-5, 4].map((y) => ({ ...at(-1, y), length: 7, vertical: false, health: 300 }))
  const templates = save.buildings
  save.buildings = []
  function building(type, x, y, owner = 'player1', damage = 0) {
    const b = templates.find((b) => b.type === type && b.owner === owner)
    save.buildings.push({ ...b, ...at(x, y), health: b.maxHealth - damage })
  }
  building('constructionYard', -20, -3)
  building('powerPlant', -14, -3, 'player1', 110)
  building('vehicleFactory', -10, -3, 'player1', 160)
  building('oreRefinery', -20, 6)
  building('helipad', -14, 6)
  building('radarStation', -20, 1)
  building('constructionYard', 24, -3, 'player2')
  building('vehicleFactory', 18, -3, 'player2')
  building('powerPlant', 18, 2, 'player2')
  save.fires = [
    [-13, -2],
    [-13, -1],
    [-9, -2],
    [-8, -2],
    [-8, -1]
  ].map(([x, y]) => ({ ...at(x, y), age: 44 }))
  const prototypes = save.units
  save.units = []
  function add(type, x, y, angle = 0, enemy = false) {
    const template = prototypes.find((u) => u.type === type)
    const { maxHealth } = UNIT_PROPERTIES[type]
    const terrain = grid[origin + y][origin + x].type
    if (
      !template?.isAirUnit &&
      type !== 'c5Galaxy' &&
      Boolean(UNIT_PROPERTIES[type].isNaval) !== (terrain === 'water')
    )
      throw Error(type + ' on ' + terrain)
    const tile = at(x, y)
    const unit = {
      ...template,
      type,
      id: 'battle-' + save.units.length,
      owner: enemy ? 'player2' : 'player1',
      tileX: tile.x,
      tileY: tile.y,
      x: tile.x * TILE_SIZE,
      y: tile.y * TILE_SIZE,
      direction: angle,
      turretDirection: angle,
      targetId: null,
      health: maxHealth,
      maxHealth
    }
    delete unit.f22AssignedDestination
    save.units.push(unit)
    return unit
  }
  add('fireEngine', -10, 1, -1.1).extinguishing = at(-9, -2)
  add('ambulance', -15, 3, -0.4)
  add('ammunitionTruck', -12, 4)
  add('tankerTruck', -17, 5, 0.3)
  add('recoveryTank', -8, 5, -0.2)
  add('mineSweeper', -6, 4)
  add('mineLayer', -9, 7, 0.4)
  add('harvester', -16, 9, 0.6)
  add('harvester', 18, -7, -2.1, true)
  for (const enemy of [false, true]) {
    const line = (type, x, y, a = 0) =>
      add(type, enemy ? 4 - x : x, enemy ? y + 1 : y, enemy ? Math.PI - a : a, enemy)
    line('tank-v3', -1, 4).muzzleFlashStartTime = 11975
    line('tank-v2', -2, -5).muzzleFlashStartTime = 11980
    line('tank_v1', -3, 2, 0.25)
    line('lightTank', -2, -3, -0.2)
    line('rocketTank', -5, 0, 0.2)
    line('tank-v3', -6, 2, 0.22)
    line('tank-v2', -4, -2, -0.23)
    line('howitzer', -7, -5)
    line('tank_v1', -5, -6, 0.25)
    line('apache', -4, 9, -0.5)
    line('f35', -10, enemy ? -9 : -7, 0.2)
    line('f22Raptor', -2, -10, 0.45)
  }
  add('tank-v2', 1, -5)
  add('ammunitionTruck', 15, 3, Math.PI, true)
  add('recoveryTank', 13, 5, Math.PI, true)
  add('tank_v1', 13, -3, Math.PI + 0.35, true)
  add('lightTank', 12, 0, Math.PI, true)
  add('howitzer', 14, 1, Math.PI, true)
  add('tank_v1', 3, 5, Math.PI, true)
  add('destroyer', -2, 13, -0.35)
  add('battleship', 9, 12, Math.PI + 0.2, true)
  add('submarine', 5, 9, Math.PI, true)
  add('hovercraft', 0, 10, -0.75)
  add('supplyShip', -8, 14, -0.4)
  Object.assign(add('c5Galaxy', -3, -6, 0.28), {
    flightState: 'airborne',
    altitude: 144,
    maxAltitude: 144,
    isAirUnit: true
  })
  const tank = add('tank_v1', -6, -7, 0.28)
  tank.altitude = 85
  tank.c5Drop = {
    tile: at(-6, -7),
    target: at(-6, -7),
    startTick: 0,
    landTick: 90,
    altitude: 144,
    windX: 0,
    windY: 0,
    releaseX: tank.x,
    releaseY: tank.y
  }
  for (const [index, unit] of save.units.entries()) {
    if (!unit.c5Drop && Math.abs(unit.tileX - origin - 2) < 6 && !unit.isAirUnit) {
      unit.health = Math.round(unit.maxHealth * (0.47 + (index % 5) * 0.1))
    }
  }
  return save
}

export async function stageBattle() {
  const state = window.gameState
  setUnitShadowOffset(0.18)
  setUnitShadowOpacity(0.36)
  setWaterEffectZoom(0.26)
  setWaterEffectSaturation(0.86)
  setWaterEffectStrength(0.55)
  await Promise.all([
    new Promise(preloadF35Images),
    new Promise(preloadF22Images),
    preloadRemainingPreparedSprites([...Object.keys(UNIT_PROPERTIES), 'c5', 'tankV1', 'tankV2', 'tankV3'])
  ])
  const ready = loadGameFromState(battleSave(), 'River crossing')
  state.gamePaused = true
  await ready
  state.gamePaused = true
  state.gameStarted = true
  state.shadowOfWarEnabled = false
  state.simulationTime = 12000
  for (const unit of state.units) unit.alertMode = false
  // Projectiles are transient. Snapshot opposing volleys after the save is restored.
  for (const [type, enemy, progress] of [
    ['rocketTank', false, 0.42],
    ['rocketTank', true, 0.36],
    ['howitzer', false, 0.56],
    ['howitzer', true, 0.66],
    ['tank_v1', false, 0.6],
    ['tank-v3', true, 0.49],
    ['apache', false, 0.45],
    ['apache', true, 0.39]
  ]) {
    const from = state.units.find((u) => u.type === type && u.owner === (enemy ? 'player2' : 'player1'))
    const target = state.units.find((u) => u.type === type && u.owner !== from.owner)
    const vx = target.x - from.x,
      vy = target.y - from.y
    const point = (t) => ({
      x: from.x + TILE_SIZE / 2 + vx * t,
      y: from.y + TILE_SIZE / 2 + vy * t - (from.altitude || 0) * 0.4
    })
    from.turretDirection = Math.atan2(vy, vx)
    from.target = target
    bullets.push({
      ...point(progress),
      vx,
      vy,
      id: bullets.length + 1,
      shooter: from,
      target,
      homing: type === 'rocketTank' || type === 'apache',
      trail: [point(0.1), point(progress)]
    })
  }
  if (bridges(state.mapGrid).length !== 2 || !state.units.some((u) => u.c5Drop))
    throw Error('Incomplete battle')
  const engine = state.units.find((u) => u.type === 'fireEngine')
  engine.extinguishing = at(-9, -2)
  for (const [x, y, enemy, age] of [
    [-1.6, 4, true, 125],
    [5, -4, false, 95],
    [7.5, 2, false, 210],
    [-4, -3, true, 60]
  ]) {
    const shooter = state.units.find(
      (u) => u.owner === (enemy ? 'player2' : 'player1') && u.type === 'rocketTank'
    )
    const impact = createImpactVisual(center(x), center(y), state.simulationTime - age, 14, shooter)
    impact.visualSeed = age
    state.explosions.push(impact)
  }
}

export function frameBattle(x, y) {
  const state = window.gameState
  const canvas = document.getElementById('gameCanvas')
  state.smoothScroll.active = false
  state.scrollOffset.x = center(x) - canvas.clientWidth / 2
  state.scrollOffset.y = center(y) - canvas.clientHeight / 2
  window.gameInstance.gameLoop.requestRender()
}

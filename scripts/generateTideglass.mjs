import { writeAsset } from './saveAsset.mjs'
import { chapters } from '../src/missions/tideglass.js'
import { buildingData } from '../src/data/buildingData.js'
import { TILE_SIZE, UNIT_PROPERTIES, UNIT_GAS_PROPERTIES } from '../src/config.js'
import { GAME_STATE_SCHEMA_VERSION } from '../src/gameStateSchema.js'
import { ensureServiceRadius } from '../src/utils/serviceRadius.js'

const yard = 'constructionYard'
const plant = 'powerPlant'
const mill = 'oreRefinery'
const factory = 'vehicleFactory'
const radar = 'radarStation'
const command = 'commandCenter'
const receiver = 'civilianReceiverStation'
const base = [plant, mill, factory, plant]
const districts = [
  ['hospital'], [], [plant, factory, plant], [plant, mill],
  [...base, 'hospital'], base, [...base, 'hospital'],
  [plant, mill, factory, radar, command], [...base, radar, command, plant],
  [...base, radar, command, 'technologyResearchCenter', 'spaceshipFactory', receiver]
]
const slots = [[30, 30], [26, 30], [34, 30], [30, 26], [26, 26], [34, 26], [30, 22], [26, 22], [34, 22], [36, 34]]
const owner = 'player1'
const size = 64

for (const [index, chapter] of chapters.entries()) {
  const { id, title, opening } = chapter
  const n = index + 1
  const types = [yard, ...districts[index]]
  const buildings = types.map((type, i) => {
    const [x, y] = slots[i]
    const { width, height, power, health: maxHealth } = buildingData[type]
    const damaged = (n === 4 && type === plant) || type === receiver
    const building = {
      id: i ? id + '-' + i : owner, type, owner, x, y, width, height, power,
      maxHealth, health: damaged ? maxHealth / 2 : maxHealth, isBuilding: true,
      constructionFinished: true, constructionStartTime: -5000, rallyPoint: null,
      ...(i ? {} : { isHuman: true, budget: 0, productionCountdown: 0 })
    }
    ensureServiceRadius(building)
    return building
  })
  const power = buildings.reduce((sum, b) => sum + b.power, 0)
  const production = buildings.reduce((sum, b) => sum + Math.max(0, b.power), 0)
  const orePositions = []
  const mapGridTypes = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => {
    const shore = Math.round(4 * Math.sin((x + n * 3) / 5))
    if (y > 52 - n + shore || y < 5 + n + shore) return 'water'
    if (n === 7 && x >= 38 && x <= 41 && Math.abs(y - 34) > 1) return 'water'
    if ((y === 34 && x > 10 && x < 54) || (x === 29 && y > 18 && y < 41)) return 'street'
    if (Math.hypot(x - 15 - n % 4, y - 21 - n) < 4 || Math.hypot(x - 50, y - 40 + n) < 3) return 'rock'
    if (Math.hypot(x - 43, y - 25 - n % 5) <= 3) orePositions.push({ x, y })
    return 'land'
  }))
  const { health, maxHealth, medics, maxMedics } = UNIT_PROPERTIES.ambulance
  const maxGas = UNIT_GAS_PROPERTIES.ambulance.tankSize
  const units = [1, 5, 7].includes(n) ? [{
    id: id + '-van', type: 'ambulance', owner, x: 32 * TILE_SIZE, y: 34 * TILE_SIZE,
    tileX: 32, tileY: 34, health, maxHealth, maxGas, gas: n === 5 ? 10 : maxGas,
    medics, maxMedics, direction: 0, path: []
  }] : []
  const state = {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    gameState: {
      currentSessionId: id, mapSeed: id, playerCount: 1, humanPlayer: owner,
      mapTilesX: size, mapTilesY: size, money: 30000, startMoney: 30000,
      gameTime: 0, frameCount: 0, gameStarted: true, gameOver: false, gamePaused: false,
      gameResult: null, gameOverMessage: null, speedMultiplier: 1, isSpectator: false,
      totalMoneyEarned: 0, defeatedPlayers: [], shadowOfWarEnabled: false,
      powerSupply: power, playerPowerSupply: power, playerPowerConsumption: production - power,
      playerTotalPowerProduction: production, radarActive: types.includes(radar) && power > 0,
      availableBuildingTypes: [yard, plant, mill, factory, 'hospital', 'gasStation', 'vehicleWorkshop', radar, 'street', ...(types.includes(command) ? ['technologyResearchCenter'] : [])],
      availableUnitTypes: types.includes(mill) && types.includes(factory) ? ['harvester'] : [],
      newBuildingTypes: [], newUnitTypes: [], achievedMilestones: []
    },
    buildings, units, orePositions, mapGridTypes, unitWrecks: [], targetedOreTiles: {},
    factoryRallyPoints: [{ id: owner, rallyPoint: null }], aiFactoryBudgets: {},
    achievedMilestones: [], productionQueueState: null
  }
  writeAsset('src/missions/' + id + '.cfbz', { id, label: title, description: opening, time: Date.UTC(2026, 11, n), state: JSON.stringify(state) })
}

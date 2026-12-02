import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { parseCFBL } from '../../src/automation/cfbl/index.js'
import { updateAutoBuildingRepairs, updateBuildingsUnderRepair } from '../../src/buildings.js'
import { getCombatManeuver, prepareCombatManeuvers } from '../../src/game/combatManeuvers.js'
import { applyMapAction } from '../../src/ui/mapActions/mapActionCommands.js'
import { updateCombatStances } from '../../src/game/combatStances.js'
import { isHoldingStance } from '../../src/game/combatStanceState.js'
import { rebuildSpatialQuadtree, initSpatialQuadtree } from '../../src/game/spatialQuadtree.js'
import { noteDirectOrder } from '../../src/policies/policyEngine.js'
import { recordUnitHit } from '../../src/game/hitRecord.js'
import { getEffectiveFireRange } from '../../src/game/unitCombat/fireRange.js'
import { TILE_SIZE } from '../../src/config.js'
import { AUTO_REPAIR_PERK_ID, EVASIVE_MOVEMENT_PERK_ID, STRAFE_PERK_ID, STANCE_PERK_ID } from '../../src/perks/perkCatalog.js'
import { adjustPerkStars, applyPerkPurchase, exportPerkState, hasLivingCommandCenter, resetPerkState, restorePerkState } from '../../src/perks/perkState.js'
import { exportAutomationSession, isAutoRepairOptedIn, resetPolicyStore, restoreAutomationSession, setAutoRepairOptIn } from '../../src/policies/policyStore.js'

const owner = 'player1'
let commandCenter

beforeEach(() => {
  vi.stubGlobal('__AUTOMATION_PERK_MODE__', 'required')
  resetPolicyStore()
  resetPerkState('required')
  commandCenter = { type: 'commandCenter', owner, health: 100, maxHealth: 100, x: 2, y: 2, width: 3, height: 3 }
  gameState.buildings = [commandCenter]
  gameState.buildingsUnderRepair = []
  gameState.buildingsAwaitingRepair = []
  gameState.humanPlayer = owner
  gameState.money = 10000
  gameState.mapGrid = Array.from({ length: 28 }, () => Array.from({ length: 28 }, () => ({ type: 'land' })))
})

afterEach(() => {
  resetPolicyStore()
  resetPerkState()
  vi.unstubAllGlobals()
})

function unlockStances() {
  adjustPerkStars(owner, 13)
  for (const id of ['cc.unit.start', 'cc.unit.do.patrol', EVASIVE_MOVEMENT_PERK_ID, STRAFE_PERK_ID, STANCE_PERK_ID]) {
    expect(applyPerkPurchase(owner, id).ok).toBe(true)
  }
}

describe('Command Center building maintenance and ground combat perks', () => {
  it('[U07437] unlocks automatic repair for three stars and starts every eligible repair immediately', () => {
    adjustPerkStars(owner, 3)
    expect(applyPerkPurchase(owner, AUTO_REPAIR_PERK_ID).ok).toBe(true)
    const ready = { type: 'powerPlant', owner, health: 100, maxHealth: 200, x: 2, y: 1 }
    const burning = { ...ready, type: 'oreRefinery', x: 3 }
    const cooling = { ...ready, x: 4, lastAttackedTime: 100 }
    const enemy = { ...ready, owner: 'player2' }
    gameState.buildings.push(ready, burning, cooling, enemy)
    gameState.mapGrid[1][3].fire = {}
    updateAutoBuildingRepairs(gameState, 100)
    expect(gameState.buildingsUnderRepair).toHaveLength(0)
    setAutoRepairOptIn(owner, true)
    updateAutoBuildingRepairs(gameState, 100)
    expect(gameState.buildingsUnderRepair.map(repair => repair.building)).toEqual([ready])

    gameState.mapGrid[1][3].fire = null
    updateAutoBuildingRepairs(gameState, 10100)
    expect(gameState.buildingsUnderRepair.map(repair => repair.building)).toEqual([ready, burning, cooling])
  })

  it('[U07438] keeps acquired perks and enabled repair through a sale, save restore and rebuild', () => {
    adjustPerkStars(owner, 3)
    applyPerkPurchase(owner, AUTO_REPAIR_PERK_ID)
    setAutoRepairOptIn(owner, true)
    const building = { type: 'powerPlant', owner, health: 100, maxHealth: 200, x: 2, y: 1 }
    gameState.buildings.push(building)
    updateAutoBuildingRepairs(gameState, 0)
    commandCenter.isBeingSold = true
    expect(hasLivingCommandCenter(owner)).toBe(false)
    updateBuildingsUnderRepair(gameState, 100)
    updateBuildingsUnderRepair(gameState, 1000)
    expect(building.health).toBe(100)
    const perks = exportPerkState()
    const automation = exportAutomationSession([])
    resetPolicyStore()
    resetPerkState('required')
    restorePerkState(perks)
    restoreAutomationSession(automation, [])
    expect(isAutoRepairOptedIn(owner)).toBe(true)
    gameState.buildings.push({ ...commandCenter, isBeingSold: false })
    updateBuildingsUnderRepair(gameState, 1200)
    expect(building.health).toBeGreaterThan(100)
    expect(applyPerkPurchase(owner, AUTO_REPAIR_PERK_ID).reason).toBe('owned')
  })

  it('[U07439] makes repair and sell legal CFBL base effects with bounded building selections', () => {
    adjustPerkStars(owner, 2)
    expect(applyPerkPurchase(owner, 'cc.base.start').ok).toBe(true)
    function parse(action) {
      return parseCFBL(`build building { scope global; run once; start 1; state 1 { do ${action}; } }`).diagnostics
    }
    expect(parse('repairBuilding(buildingType=any)')).toEqual([])
    expect(parse('sellBuilding(buildingType=commandCenter)')).toEqual([])
    expect(parse('sellBuilding(buildingType=any)')).not.toEqual([])
  })

  it('[U07440] sidesteps incoming fire and circles within weapon range only for eligible ground units', () => {
    adjustPerkStars(owner, 11)
    for (const id of ['cc.unit.start', 'cc.unit.do.patrol', EVASIVE_MOVEMENT_PERK_ID, STRAFE_PERK_ID]) {
      expect(applyPerkPurchase(owner, id).ok).toBe(true)
    }
    const tank = { owner, type: 'tank', x: TILE_SIZE * 10, y: TILE_SIZE * 10, health: 100, tileX: 10 }
    const enemy = { ...tank, owner: 'player2', x: tank.x + getEffectiveFireRange(tank) - 5 }
    const harvester = { ...tank, type: 'harvester' }
    const plane = { ...tank, type: 'f35', isAirUnit: true }
    tank.target = enemy
    prepareCombatManeuvers([tank, harvester, plane], [{ shooter: enemy, target: harvester }, { shooter: enemy, target: plane }])
    const plan = getCombatManeuver(tank, gameState.mapGrid, null, 0)
    expect(Math.abs(plan.y - tank.y)).toBeGreaterThan(Math.abs(plan.x - tank.x))
    expect(Math.hypot(plan.x - enemy.x, plan.y - enemy.y)).toBeLessThan(getEffectiveFireRange(tank))
    expect(getCombatManeuver(harvester, gameState.mapGrid, null, 0).y).not.toBe(harvester.y)
    expect(getCombatManeuver(plane, gameState.mapGrid, null, 0)).toBeNull()

    commandCenter.health = 0
    prepareCombatManeuvers([tank], [])
    expect(getCombatManeuver(tank, gameState.mapGrid, null, 0)).toBeNull()
    commandCenter.health = 100
    prepareCombatManeuvers([tank], [])
    expect(getCombatManeuver(tank, gameState.mapGrid, null, 0)).not.toBeNull()
  })

  it('[U07442] applies stance settings to the selected owned combat units and retains them across direct orders', () => {
    const tank = { id: 'a', owner, type: 'tank', health: 100 }
    const ship = { id: 'b', owner, type: 'battleship', health: 100 }
    const aircraft = { id: 'c', owner, type: 'apache', health: 100 }
    const support = { id: 'd', owner, type: 'harvester', health: 100 }
    const enemy = { id: 'e', owner: 'player2', type: 'tank', health: 100 }
    const context = { units: [tank, ship, aircraft, support, enemy] }
    const payload = { action: 'stance', stance: 'passive', entityIds: context.units.map(unit => unit.id) }
    expect(applyMapAction(payload, owner, context)).toBe(false)
    unlockStances()
    expect(applyMapAction(payload, owner, context)).toBe(true)
    expect(context.units.map(unit => unit.combatStance)).toEqual(['passive', 'passive', 'passive', undefined, undefined])
    tank.target = enemy
    noteDirectOrder([tank], 0)
    expect(tank.combatStance).toBe('passive')
    tank.target = null
    noteDirectOrder([tank], 100)
    expect(tank.combatStance).toBe('passive')
  })

  it('[U07443] honors passive, flee, range and chase stances and suspends the assigned stance after a sale', () => {
    unlockStances()
    const tank = { id: 'tank', owner, type: 'tank', x: TILE_SIZE * 10, y: TILE_SIZE * 10, health: 100, tileX: 10, tileY: 10 }
    const enemy = { ...tank, id: 'enemy', owner: 'player2', x: TILE_SIZE * 22, tileX: 22 }
    const units = [tank, enemy]
    const state = gameState
    const handleMovementCommand = vi.fn()
    const commands = { handleMovementCommand }
    const ctx = { units }
    const select = stance => applyMapAction({ action: 'stance', stance, entityIds: [tank.id] }, owner, ctx)
    const update = now => updateCombatStances(units, state, state.mapGrid, commands, now)
    recordUnitHit(tank, enemy, true, 100)
    select('passive')
    update(100)
    expect(tank.target).toBeUndefined()
    select('flee')
    update(100)
    expect(handleMovementCommand).toHaveBeenCalledOnce()
    select('returnFire')
    update(100)
    expect(tank.target).toBeUndefined()
    select('pursueAttacker')
    update(100)
    expect(tank.target).toBe(enemy)
    expect(isHoldingStance(tank)).toBe(false)
    enemy.x = TILE_SIZE * 15
    enemy.tileX = 15
    select('returnFire')
    update(100)
    expect(tank.target).toBe(enemy)
    expect(isHoldingStance(tank)).toBe(true)
    initSpatialQuadtree(28 * TILE_SIZE, 28 * TILE_SIZE)
    rebuildSpatialQuadtree(units)
    select('engage')
    update(3000)
    expect(tank.target).toBe(enemy)
    expect(isHoldingStance(tank)).toBe(true)
    select('pursueEnemies')
    tank.moveTarget = { x: 9, y: 10 }
    update(3000)
    expect(tank.target).toBeNull()
    expect(tank.moveTarget).toEqual({ x: 9, y: 10 })
    tank.moveTarget = null
    update(3000)
    expect(tank.target).toBe(enemy)
    expect(isHoldingStance(tank)).toBe(false)
    commandCenter.isBeingSold = true
    update(4000)
    expect(tank.target).toBeNull()
    expect(tank.combatStance).toBe('pursueEnemies')
    commandCenter.isBeingSold = false
    update(4500)
    expect(tank.target).toBe(enemy)
  })
})

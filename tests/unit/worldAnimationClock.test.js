import { afterEach, describe, expect, it, vi } from 'vitest'
import { BuildingRenderer } from '../../src/rendering/buildingRenderer.js'
import { UnitRenderer } from '../../src/rendering/unitRenderer.js'
import { gameState } from '../../src/gameState.js'
import { drawStatusBar } from '../../src/utils/statusBarGradient.js'

vi.mock('../../src/rendering.js', () => ({
  getMapRenderer: vi.fn(), getTextureManager: vi.fn(), getGameRenderer: vi.fn(),
  preloadTileTextures: vi.fn(), notifyTileMutation: vi.fn(), prepareSatelliteMinimap: vi.fn(), publishPreparedRuntimeMap: vi.fn()
}))
vi.mock('../../src/utils/statusBarGradient.js', async(importOriginal) => ({
  ...await importOriginal(), drawStatusBar: vi.fn(), paintStatusBarTrack: vi.fn(), fillStatusBar: vi.fn(), paintStatusBarOutline: vi.fn()
}))

const original = { simulationTime: gameState.simulationTime, factories: gameState.factories, buildingsUnderRepair: gameState.buildingsUnderRepair }
afterEach(() => {
  Object.assign(gameState, original)
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function paintContext() {
  return {
    beginPath: vi.fn(), stroke: vi.fn(), arc: vi.fn(), save: vi.fn(), restore: vi.fn(),
    moveTo: vi.fn(), lineTo: vi.fn(), drawImage: vi.fn(), strokeText: vi.fn(), fillText: vi.fn(),
    closePath: vi.fn(), fill: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn()
  }
}

describe('world animations follow simulation phase', () => {
  it('[U07559] freezes building repair pulse and unit alert ring at the same simulated instant across real frames', () => {
    const building = {}
    gameState.buildingsUnderRepair = [{ building }]
    const renderer = Object.assign(Object.create(BuildingRenderer.prototype), { repairBadgeImage: { complete: true, naturalWidth: 64 } })
    const units = Object.create(UnitRenderer.prototype)
    const ctx = paintContext()
    const draw = simulationTime => {
      gameState.simulationTime = simulationTime
      ctx.globalAlpha = 1
      renderer.renderRepairAnimation(ctx, building, 10, 10, 32, 32)
      units.renderAlertMode(ctx, { type: 'tank-v2', alertMode: true }, 12, 12)
      return [ctx.globalAlpha, ctx.strokeStyle]
    }
    const wall = vi.spyOn(performance, 'now').mockReturnValue(10)
    const first = draw(100)
    wall.mockReturnValue(4555)
    expect(draw(100)).toEqual(first)
    expect(draw(500)).not.toEqual(first)
  })

  it('[U07560] renders AI production and reload progress using their simulation timestamps', () => {
    const renderer = Object.create(BuildingRenderer.prototype)
    const ctx = paintContext()
    gameState.factories = [{ id: 'enemy-fixture', currentlyBuilding: 'powerPlant', buildStartTime: 1000, buildDuration: 4000 }]
    const mockWall = vi.spyOn(performance, 'now').mockReturnValue(99999)
    const draw = simulationTime => {
      gameState.simulationTime = simulationTime
      renderer.renderFactoryProductionProgress(ctx, { type: 'constructionYard', id: 'yard', owner: 'enemy-fixture' }, 0, 0, 32, 32)
      renderer.renderTurretAmmo(ctx, { type: 'rocketTurret', selected: true, ammo: 20, maxAmmo: 20, fireCooldown: 4000, lastShotTime: 1000 }, 0, 0, 32, 32)
      return [vi.mocked(drawStatusBar).mock.lastCall?.[6], ctx.moveTo.mock.lastCall?.[1]]
    }
    const first = draw(2000)
    expect(first).toEqual(['#4CAF50', 22])
    expect(vi.mocked(drawStatusBar).mock.lastCall?.[5]).toBe(0.25)
    mockWall.mockReturnValue(700)
    expect(draw(2000)).toEqual(first)
    expect(draw(3000)).toEqual(['#4CAF50', 16])
    expect(vi.mocked(drawStatusBar).mock.lastCall?.[5]).toBe(0.5)
  })
  it('[U07561] holds flags, target and service indicators on the same phase while sim time is paused', () => {
    const buildings = Object.create(BuildingRenderer.prototype)
    const units = Object.assign(Object.create(UnitRenderer.prototype), { repairIcon: {} })
    const draw = simulationTime => {
      gameState.simulationTime = simulationTime
      const ctx = paintContext()
      buildings.renderOwnerIndicator(ctx, { width: 3, height: 3, owner: 'player1', type: 'powerPlant' }, 0, 0)
      const flag = ctx.lineTo.mock.calls.map(([, y]) => y)
      buildings.drawAttackTargetIndicator(ctx, 32, 32, true, null)
      const buildingAttack = ctx.moveTo.mock.lastCall[1]
      units.drawAttackTargetIndicator(ctx, 32, 32, true, null)
      const unitAttack = ctx.moveTo.mock.lastCall[1]
      units.renderUtilityServiceIndicator(ctx, { beingServedByAmbulance: true }, 32, 32)
      const utility = ctx.moveTo.mock.lastCall[1]
      units.renderWorkshopRepairIndicator(ctx, { repairingAtWorkshop: true }, 32, 32)
      return [flag, buildingAttack, unitAttack, utility, ctx.drawImage.mock.lastCall[2]]
    }
    const wall = vi.spyOn(performance, 'now').mockReturnValue(50)
    const first = draw(100)
    wall.mockReturnValue(16000)
    expect(draw(100)).toEqual(first)
    draw(500).forEach((value, index) => expect(value).not.toEqual(first[index]))
  })

})

import { describe, expect, it, vi } from 'vitest'
import { addFixedOccupancy, addMovableOccupancy, movableOccupancyCount } from '../../src/game/occupancyTags.js'
import { advanceOrdinaryWorkshopServices, cancelOrdinaryWorkshopService, getOrdinaryWorkshopGeometry, isOrdinaryWorkshopEligible, requestOrdinaryWorkshopService, restoreOrdinaryWorkshopServices } from '../../src/game/ordinaryWorkshopLift.js'
const T = 32
const hooks = () => ({ start: vi.fn(), repair: vi.fn(() => false), finish: vi.fn(), deliver: vi.fn() })
function fixture() {
  const workshop = { id: 'ws', type: 'vehicleWorkshop', owner: 'player1', width: 3, height: 3, x: 8, y: 8, health: 100, constructionFinished: true }
  const g = getOrdinaryWorkshopGeometry(workshop)
  const mapGrid = Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => ({ type: 'land' })))
  const occupancyMap = Array.from({ length: 20 }, () => Array(20).fill(0))
  for (let y = 8; y <= 10; y++) for (let x = 8; x <= 10; x++) { mapGrid[y][x].building = workshop; occupancyMap[y][x] = addFixedOccupancy(0, 1) }
  const state = { humanPlayer: 'player1', partyStates: [{ partyId: 'player1', owner: 'Human', aiActive: false }, { partyId: 'player2', owner: 'AI', aiActive: true, lastConnectedAt: null, inviteToken: 'dormant' }], mapGrid, occupancyMap, units: [], unitWrecks: [] }
  function unit(id, x = g.entryTile.x, y = g.entryTile.y) {
    const u = { id, owner: 'player1', type: 'tankerTruck', x: x * T, y: y * T, tileX: x, tileY: y, direction: g.angle, health: 50, maxHealth: 100, path: [] }
    occupancyMap[y][x] = addMovableOccupancy(occupancyMap[y][x], 1); state.units.push(u); return u
  }
  return { workshop, g, state, unit }
}
const advance = (f, h, count = 100) => { for (let i = 0; i < count; i++) advanceOrdinaryWorkshopServices(f.state.units, [f.workshop], f.state, 50, h) }
describe('ordinary painted service lift', () => {
  it('[U15200] projects actual artwork ramp and lift with exit in the lower-left neighboring row', () => {
    const { workshop, g } = fixture()
    expect(g.lift.x - workshop.x * T).toBeCloseTo(47.47, 1)
    expect(g.lift.y - workshop.y * T).toBeCloseTo(53.27, 1)
    expect(g.entryTile).toEqual({ x: workshop.x - 1, y: workshop.y + 2 })
    expect(g.outward.x).toBeLessThan(0); expect(g.outward.y).toBeGreaterThan(0)
  })
  it('[U15201] admits only owned ordinary local service and tolerates dormant invite metadata', () => {
    const f = fixture(), u = f.unit('u')
    expect(isOrdinaryWorkshopEligible(u, f.workshop, f.state)).toBe(true)
    expect(isOrdinaryWorkshopEligible({ ...u, owner: 'other' }, f.workshop, f.state)).toBe(false)
    expect(isOrdinaryWorkshopEligible(u, f.workshop, { ...f.state, replayMode: true })).toBe(false)
    expect(isOrdinaryWorkshopEligible(u, f.workshop, { ...f.state, multiplayerSession: { status: 'connected' } })).toBe(false)
    expect(isOrdinaryWorkshopEligible(u, { ...f.workshop, constructionFinished: false }, f.state)).toBe(false)
  })
  it('[U15202] waits when the entry is occupied and grants one lift reservation without moving another queued vehicle', () => {
    const f = fixture(), h = hooks(), a = f.unit('a', 5, 10), b = f.unit('b', 5, 12), blocker = f.unit('blocker')
    requestOrdinaryWorkshopService(a, f.workshop, f.state); requestOrdinaryWorkshopService(b, f.workshop, f.state)
    advance(f, h, 5)
    expect(a.ordinaryWorkshopService.phase).toBe('waiting'); expect(b.ordinaryWorkshopService.phase).toBe('waiting')
    f.state.units.splice(f.state.units.indexOf(blocker),1)
    f.state.occupancyMap[blocker.tileY][blocker.tileX] = addMovableOccupancy(f.state.occupancyMap[blocker.tileY][blocker.tileX],-1)
    advance(f, h, 1)
    expect(a.ordinaryWorkshopService.phase).toBe('approach'); expect(b.ordinaryWorkshopService.phase).toBe('waiting')
    expect(b.path).toEqual([]); expect(h.start).not.toHaveBeenCalled()
  })
  it('[U15203] holds paid repair until the exact lift and restores the lock before safe cancellation exit', () => {
    const f = fixture(), h = hooks(), u = f.unit('u')
    requestOrdinaryWorkshopService(u, f.workshop, f.state)
    advance(f,h,100)
    expect(u.ordinaryWorkshopService.phase).toBe('repairing')
    expect(u.x + T / 2).toBeCloseTo(f.g.lift.x); expect(h.start).toHaveBeenCalledTimes(1)
    expect(movableOccupancyCount(f.state.occupancyMap[u.tileY][u.tileX])).toBe(1)
    delete u.targetWorkshop; delete u.ordinaryWorkshopMotionLocked
    restoreOrdinaryWorkshopServices(f.state.units,[f.workshop],f.state)
    expect(u.targetWorkshop).toBe(f.workshop); expect(u.ordinaryWorkshopMotionLocked).toBe(true)
    cancelOrdinaryWorkshopService(u); advance(f,h,100)
    expect(u.ordinaryWorkshopService).toBeUndefined(); expect(u.x + T / 2).toBeCloseTo(f.g.entry.x)
  })
  it('[U99911] releases a cancelled harvester safely to a free neighboring tile when the painted ramp becomes blocked', () => {
    const f = fixture(), h = hooks(), u = f.unit('u')
    u.type = 'harvester'
    requestOrdinaryWorkshopService(u, f.workshop, f.state)
    advance(f, h, 100)
    expect(u.ordinaryWorkshopService.phase).toBe('repairing')
    const entry = f.g.entryTile
    f.state.occupancyMap[entry.y][entry.x] = addFixedOccupancy(f.state.occupancyMap[entry.y][entry.x])
    const target = { x: 4, y: 8 }
    cancelOrdinaryWorkshopService(u, target)
    advance(f, h, 250)
    expect(u.ordinaryWorkshopService).toBeUndefined()
    expect(u.ordinaryWorkshopMotionLocked).toBeUndefined()
    expect(f.state.mapGrid[u.tileY][u.tileX].building).toBeUndefined()
    expect(u.manualHoldPosition).toEqual(target)
    expect(u.moveTarget).toEqual(target)
    expect(u.health).toBe(50)
  })

})

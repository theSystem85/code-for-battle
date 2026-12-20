import { describe, it, expect, vi } from 'vitest'
import { beginCrewlessRetrofit, getCrewlessOrder, getCrewlessRoster, isCrewlessActive, isCrewlessOffline, RETROFIT_DURATION_MS, updateCrewlessRetrofits } from '../../src/game/crewlessRetrofits.js'

const building = (id, type, extra = {}) => ({ id, type, owner: 'player1', x: 2, y: 2, width: 3, height: 3, health: 100, ...extra })
const unit = (id, extra = {}) => ({ id, type: 'tank_v1', owner: 'player', x: 32, y: 64, health: 100, crew: { driver: true, commander: true, loader: true }, ...extra })

describe('game crewless retrofit', () => {
  it('[U07953] supports more than ten retrofits but only ten online and rejects an enemy vehicle', () => {
    const center = building('center', 'aiCenter')
    const factory = building('factory', 'droneFactory')
    const buildings = [center, factory]
    const units = Array.from({ length: 11 }, (_, i) => unit(i))
    for (const candidate of units) expect(beginCrewlessRetrofit(candidate, factory, units, buildings)).toBe(true)
    for (const _candidate of units) updateCrewlessRetrofits(units, buildings, RETROFIT_DURATION_MS)
    expect(getCrewlessRoster(center, units).used).toBe(10)
    expect(units.filter(isCrewlessOffline)).toHaveLength(1)
    expect(getCrewlessOrder(unit('foe', { owner: 'player2' }), factory, units, buildings).ok).toBe(false)
  })

  it('[U07952] defers retrofits until a recovery tank finishes its quadcopter assignment', () => {
    const factory = building('factory', 'droneFactory')
    const carrier = unit('carrier', { type: 'recoveryTank', quadRecoveryCargo: ['drone'] })
    const units = [carrier], buildings = [factory]
    expect(beginCrewlessRetrofit(carrier, factory, units, buildings)).toBe(false)
    carrier.quadRecoveryCargo = []
    carrier.quadRecoveryOrder = { type: 'pickup', targetId: 'drone' }
    expect(beginCrewlessRetrofit(carrier, factory, units, buildings)).toBe(false)
    carrier.quadRecoveryOrder = null
    expect(beginCrewlessRetrofit(carrier, factory, units, buildings)).toBe(true)
  })

  it('[U07954] advances one adjacent job per game-time tick and only then removes crew', () => {
    const center = building('center', 'aiCenter')
    const factory = building('factory', 'droneFactory')
    const buildings = [center, factory]
    const first = unit('a'), second = unit('b')
    const units = [second, first]
    for (const candidate of units) expect(beginCrewlessRetrofit(candidate, factory, units, buildings)).toBe(true)
    updateCrewlessRetrofits(units, buildings, RETROFIT_DURATION_MS - 1)
    expect(factory.crewlessRetrofitProgressMs).toBe(RETROFIT_DURATION_MS - 1)
    expect(first.crew.loader).toBe(true)
    expect(second.crewlessRetrofit.progressMs).toBe(0)
    updateCrewlessRetrofits(units, buildings, 1)
    expect(isCrewlessActive(first)).toBe(true)
    expect(first.crew).toBeNull()
    expect(second.crewlessRetrofit.progressMs).toBe(0)
    expect(center.crewlessUsed).toBe(1)
  })

  it('[U07955] keeps the installed retrofit offline until a center is restored', () => {
    const center = building('center', 'aiCenter')
    const factory = building('factory', 'droneFactory')
    const buildings = [center, factory]
    const vehicle = unit('tank')
    const units = [vehicle]
    beginCrewlessRetrofit(vehicle, factory, units, buildings)
    updateCrewlessRetrofits(units, buildings, RETROFIT_DURATION_MS)
    center.health = 0
    updateCrewlessRetrofits(units, buildings, 16)
    expect(isCrewlessOffline(vehicle)).toBe(true)
    expect(vehicle.crew).toBeNull()
    center.health = 100
    updateCrewlessRetrofits(units, buildings, 16)
    expect(isCrewlessActive(vehicle)).toBe(true)
  })

  it('[U07956] installs offline without a center and activates when one is added', () => {
    const factory = building('factory', 'droneFactory')
    const buildings = [factory]
    const vehicle = unit('tank')
    expect(beginCrewlessRetrofit(vehicle, factory, [vehicle], buildings)).toBe(true)
    updateCrewlessRetrofits([vehicle], buildings, RETROFIT_DURATION_MS)
    expect(isCrewlessOffline(vehicle)).toBe(true)
    buildings.push(building('center', 'aiCenter'))
    updateCrewlessRetrofits([vehicle], buildings, 16)
    expect(isCrewlessActive(vehicle)).toBe(true)
  })

  it('[U07957] reassigns without an outage where possible and reports only new offline transitions', () => {
    const center = building('center', 'aiCenter')
    const second = building('second', 'aiCenter')
    const factory = building('factory', 'droneFactory')
    const vehicle = unit('tank')
    const units = [vehicle], buildings = [center, second, factory]
    const onOffline = vi.fn()
    const step = (ms, power) => updateCrewlessRetrofits(units, buildings, ms, null, null, { player1: power }, onOffline)
    expect(beginCrewlessRetrofit(vehicle, factory, units, buildings)).toBe(true)
    step(RETROFIT_DURATION_MS, 0)
    expect(vehicle.crewlessCenterId).toBe('center')
    center.health = 0
    step(1, 0)
    expect(vehicle.crewlessCenterId).toBe('second')
    expect(onOffline).not.toHaveBeenCalled()
    step(1, -1)
    step(1, -1)
    expect(isCrewlessOffline(vehicle)).toBe(true)
    expect(onOffline).toHaveBeenCalledExactlyOnceWith('player1')
    step(1, 0)
    expect(isCrewlessActive(vehicle)).toBe(true)
  })

  it('[U07576] retains existing active subscribers before reassigning displaced vehicles', () => {
    const lostCenter = building('lost', 'aiCenter', { health: 0 })
    const survivingCenter = building('survives', 'aiCenter')
    const displaced = unit('000-first', { crewlessInstalled: true, crewlessActive: true, crewlessCenterId: 'lost' })
    const survivors = Array.from({ length: 10 }, (_, i) =>
      unit(`u${i}`, { crewlessInstalled: true, crewlessActive: true, crewlessCenterId: 'survives' }))
    const units = [displaced, ...survivors]
    updateCrewlessRetrofits(units, [lostCenter, survivingCenter], 16)
    expect(survivors.every(isCrewlessActive)).toBe(true)
    expect(isCrewlessOffline(displaced)).toBe(true)
  })

  it('[U07575] clears the bay before disabling a converted vehicle without AI capacity', () => {
    const factory = building('factory', 'droneFactory')
    const vehicle = unit('tank')
    const units = [vehicle], buildings = [factory]
    const grid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'land' })))
    const move = vi.fn((u, tile) => {
      u.path = [tile]
      return true
    })
    expect(beginCrewlessRetrofit(vehicle, factory, units, buildings)).toBe(true)
    updateCrewlessRetrofits(units, buildings, RETROFIT_DURATION_MS, grid, move)
    expect(vehicle.crew.driver).toBe(true)
    expect(move).toHaveBeenCalledTimes(1)
    const [exit] = vehicle.path
    vehicle.path = []
    vehicle.x = exit.x * 32
    vehicle.y = exit.y * 32
    updateCrewlessRetrofits(units, buildings, 1, grid, move)
    expect(move).toHaveBeenCalledTimes(1)
    expect(vehicle.crew).toBeNull()
    expect(isCrewlessOffline(vehicle)).toBe(true)
  })

  it('[U07577] routes a queued vehicle outside the bay and tries an alternate approach when needed', () => {
    const factory = building('factory', 'droneFactory')
    const waiting = unit('waiting', { x: 32, y: 160 })
    const working = unit('working')
    const buildings = [factory], units = [working, waiting]
    const grid = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ({ type: 'land' })))
    let attempts = 0
    const move = vi.fn((vehicle, tile) => {
      if (++attempts === 1) return false
      vehicle.path = [tile]
      return true
    })
    for (const candidate of units) expect(beginCrewlessRetrofit(candidate, factory, units, buildings)).toBe(true)
    updateCrewlessRetrofits(units, buildings, 16, grid, move)
    expect(move).toHaveBeenCalledTimes(2)
    expect(move.mock.calls.every(([vehicle]) => vehicle === waiting)).toBe(true)
    expect(move.mock.calls[0][1]).not.toEqual(move.mock.calls[1][1])
    expect(waiting.crewlessRetrofit.progressMs).toBe(0)
    expect(waiting.path).toHaveLength(1)
    expect(working.crewlessRetrofit.progressMs).toBe(16)
  })

  it('[U07958] does not advance en route and cancels after factory loss', () => {
    const center = building('center', 'aiCenter')
    const factory = building('factory', 'droneFactory')
    const buildings = [center, factory]
    const vehicle = unit('tank', { x: 1000 })
    const units = [vehicle]
    beginCrewlessRetrofit(vehicle, factory, units, buildings)
    updateCrewlessRetrofits(units, buildings, RETROFIT_DURATION_MS)
    expect(vehicle.crewlessRetrofit.progressMs).toBe(0)
    factory.health = 0
    updateCrewlessRetrofits(units, buildings, 16)
    expect(vehicle.crewlessRetrofit).toBeNull()
    expect(vehicle.crew.driver).toBe(true)
    expect(center.crewlessUsed).toBe(0)
  })
})

import { describe, it, expect, vi } from 'vitest'
import '../setup.js'

vi.mock('../../src/benchmark/benchmarkScenario.js', () => ({}))
vi.mock('../../src/benchmark/benchmarkRunner.js', () => ({}))
vi.mock('../../src/buildings.js', () => ({
  buildingData: {
    rocketTurret: { fireRange: 10 },
    powerPlant: { width: 2, height: 2, health: 300 },
    concreteWall: { width: 1, height: 1, health: 100 }
  }
}))

import {
  applyStaticObstacleCollisionResponse,
  applyUnitCollisionResponse,
  calculateCollisionAvoidance,
  checkUnitCollision,
  resolveNavalShoreOverlap
} from '../../src/game/movementCollision.js'
import { MovementCollisionIndex } from '../../src/game/movementCollisionIndex.js'
import { initSpatialQuadtree, rebuildSpatialQuadtree } from '../../src/game/spatialQuadtree.js'

function createMapGrid(width = 6, height = 6) {
  return Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ({ type: 'grass', building: null }))
  )
}

function createOccupancyMap(width = 6, height = 6) {
  return Array.from({ length: height }, () => Array(width).fill(0))
}

describe('movementCollision environment response', () => {
  it.each([true, false])('[U07126] keeps idle overflow vehicles stationary when boarding contact is detected by either unit (%s)', boarderUpdates => {
    const mapGrid = createMapGrid()
    const occupancyMap = createOccupancyMap()
    const boarder = {
      id: 'boarding', type: 'tank_v1', owner: 'player1', health: 100,
      x: 64, y: 64, pendingTransportId: 'ferry', moveTarget: { x: 4, y: 2 },
      movement: { velocity: { x: 1, y: 0 }, targetVelocity: { x: 1, y: 0 }, currentSpeed: 1 }
    }
    const idle = {
      id: 'overflow', type: 'tank_v1', owner: 'player1', health: 100,
      x: 84, y: 64, path: [], moveTarget: null,
      movement: { velocity: { x: 0, y: 0 }, targetVelocity: { x: 0, y: 0 }, currentSpeed: 0 }
    }
    const units = [boarder, idle]
    initSpatialQuadtree(192, 192)
    rebuildSpatialQuadtree(units)
    const updated = boarderUpdates ? boarder : idle
    const collision = checkUnitCollision(updated, mapGrid, occupancyMap, units)
    expect(collision.type).toBe('unit')
    const index = new MovementCollisionIndex()
    index.rebuild(units, mapGrid[0].length)
    applyUnitCollisionResponse(updated, updated.movement, collision, units, [], null, mapGrid, occupancyMap, [], index)
    expect({ x: idle.x, y: idle.y, path: idle.path, target: idle.moveTarget }).toEqual({ x: 84, y: 64, path: [], target: null })
    expect(boarder.x).toBeLessThan(64)
    expect(idle.movement.velocity).toEqual({ x: 0, y: 0 })
  })

  it('[U07200] checks live cross-cell blockers while excluding the moving unit’s own occupancy', () => {
    const mapGrid = createMapGrid()
    const occupancyMap = createOccupancyMap()
    const tank = { id: 'tank', x: 48, y: 32, health: 100 }
    const blocker = { id: 'blocker', x: 112, y: 32, health: 100 }
    const units = [tank, blocker]
    const index = new MovementCollisionIndex()
    index.rebuild(units, mapGrid[0].length)
    occupancyMap[1][2] = 1

    const collide = () => {
      const movement = { velocity: { x: -2, y: 0 }, currentSpeed: 2 }
      applyStaticObstacleCollisionResponse(
        tank, movement, { type: 'terrain', tileX: 1, tileY: 1 },
        47, 32, mapGrid, occupancyMap, units, [], index
      )
    }

    blocker.x = 70
    index.update(blocker)
    collide()
    expect(tank.x).toBe(48)

    blocker.x = 112
    index.update(blocker)
    collide()
    expect(tank.x).toBeGreaterThan(48)
  })

  it('[U07127] lets a ferry approach its own boarding line without being repelled offshore', () => {
    const mapGrid = Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => ({ type: 'water' })))
    const ferry = {
      id: 'ferry', type: 'vehicleFerry', isNaval: true, owner: 'player1', health: 100,
      x: 320, y: 160, direction: Math.PI,
      movement: { velocity: { x: -0.3, y: 0 }, targetVelocity: { x: -0.3, y: 0 } }
    }
    const cargo = { id: 'cargo', type: 'tank_v1', owner: 'player1', health: 100, x: 256, y: 160 }
    const units = [ferry, cargo]
    initSpatialQuadtree(640, 640)
    rebuildSpatialQuadtree(units)
    expect(calculateCollisionAvoidance(ferry, units, mapGrid, createOccupancyMap(20, 20))).toEqual({ x: 0, y: 0 })
    cargo.x = ferry.x - 24
    rebuildSpatialQuadtree(units)
    expect(calculateCollisionAvoidance(ferry, units, mapGrid, createOccupancyMap(20, 20)).x).toBeGreaterThan(0)
    cargo.pendingTransportId = ferry.id
    expect(calculateCollisionAvoidance(ferry, units, mapGrid, createOccupancyMap(20, 20))).toEqual({ x: 0, y: 0 })
  })

  it('[U03027] detects coincident rotated naval hulls instead of allowing stacked ship images', () => {
    const mapGrid = Array.from({ length: 20 }, () =>
      Array.from({ length: 20 }, () => ({ type: 'water', building: null })))
    const movement = () => ({
      velocity: { x: 0, y: 0 },
      targetVelocity: { x: 0, y: 0 },
      currentSpeed: 0
    })
    const first = {
      id: 'destroyer-a', type: 'destroyer', isNaval: true, health: 100,
      x: 160, y: 160, direction: 0, movement: movement()
    }
    const second = {
      id: 'destroyer-b', type: 'destroyer', isNaval: true, health: 100,
      x: 160, y: 160, direction: Math.PI / 2, movement: movement()
    }

    initSpatialQuadtree(640, 640)
    rebuildSpatialQuadtree([first, second])

    const collision = checkUnitCollision(first, mapGrid, createOccupancyMap(20, 20), [first, second])
    expect(collision.collided).toBe(true)
    expect(collision.type).toBe('unit')
    expect(collision.other).toBe(second)
    expect(collision.data.overlap).toBeGreaterThan(0)
  })

  it('[U03028] pushes a broadside ship during rotating contact and applies greater side damage', () => {
    const mapGrid = Array.from({ length: 30 }, () => Array.from({ length: 30 }, () => ({ type: 'water' })))
    const occupancyMap = createOccupancyMap(30, 30)
    const moving = {
      id: 'turning', type: 'destroyer', isNaval: true, owner: 'player1', health: 100,
      x: 320, y: 320, direction: Math.PI / 2, navalAngularVelocity: 0.04,
      movement: { velocity: { x: 0, y: 0 }, targetVelocity: { x: 0, y: 0 }, currentSpeed: 0 }
    }
    const struck = {
      id: 'broadside', type: 'destroyer', isNaval: true, owner: 'player1', health: 100,
      x: 320, y: 350, direction: 0,
      movement: { velocity: { x: 0, y: 0 }, targetVelocity: { x: 0, y: 0 }, currentSpeed: 0 }
    }
    initSpatialQuadtree(960, 960)
    rebuildSpatialQuadtree([moving, struck])
    const collision = checkUnitCollision(moving, mapGrid, occupancyMap, [moving, struck])
    const beforeY = struck.y

    applyUnitCollisionResponse(moving, moving.movement, collision, [moving, struck], [], { simulationTime: 1000 }, mapGrid, occupancyMap)

    expect(struck.y).not.toBe(beforeY)
    expect(struck.health).toBeLessThan(moving.health)
  })

  it('[U03029] stores a decaying repulsion force instead of abruptly rewriting the movement vector', () => {
    const mapGrid = createMapGrid()
    const occupancyMap = createOccupancyMap()
    const unit = {
      id: 'tank-1',
      type: 'tank_v1',
      owner: 'player1',
      x: 32,
      y: 32,
      movement: {
        velocity: { x: 1.6, y: 0.15 },
        targetVelocity: { x: 1.6, y: 0.15 },
        currentSpeed: 1.61
      }
    }

    mapGrid[1][2].building = { id: 'wall-1', type: 'concreteWall', owner: 'enemy' }

    applyStaticObstacleCollisionResponse(
      unit,
      unit.movement,
      { collided: true, type: 'building', tileX: 2, tileY: 1, building: mapGrid[1][2].building },
      46,
      32,
      mapGrid,
      occupancyMap,
      [unit],
      []
    )

    expect(unit.movement.velocity.x).toBeCloseTo(1.6, 5)
    expect(unit.movement.velocity.y).toBeCloseTo(0.15, 5)
    expect(unit.movement.staticCollisionForce).toBeTruthy()
    expect(unit.movement.staticCollisionForce.x).toBeLessThan(0)
    expect(unit.movement.staticCollisionForce.y).toBeCloseTo(0, 5)
    expect(Math.hypot(unit.movement.staticCollisionForce.x, unit.movement.staticCollisionForce.y)).toBeLessThanOrEqual(unit.movement.currentSpeed + 0.01)
    expect(unit.x).toBeLessThan(32)
    expect(unit.x).toBeGreaterThan(30)
  })

  it('[U03030] keeps the same capped separation envelope while applying a softer immediate position correction', () => {
    const mapGrid = createMapGrid()
    const occupancyMap = createOccupancyMap()

    const staticUnit = {
      id: 'tank-static',
      type: 'tank_v1',
      owner: 'player1',
      x: 32,
      y: 32,
      movement: {
        velocity: { x: 1.2, y: 0 },
        targetVelocity: { x: 1.2, y: 0 },
        currentSpeed: 1.2
      }
    }

    const unitUnit = {
      id: 'tank-unit',
      type: 'tank_v1',
      owner: 'player1',
      x: 32,
      y: 32,
      movement: {
        velocity: { x: 1.2, y: 0 },
        targetVelocity: { x: 1.2, y: 0 },
        currentSpeed: 1.2
      }
    }

    const otherUnit = {
      id: 'tank-other',
      type: 'tank_v1',
      owner: 'player1',
      x: 54,
      y: 32,
      health: 100,
      movement: {
        velocity: { x: 0, y: 0 },
        targetVelocity: { x: 0, y: 0 },
        currentSpeed: 0
      }
    }

    mapGrid[1][2].building = { id: 'wall-2', type: 'concreteWall', owner: 'enemy' }

    applyStaticObstacleCollisionResponse(
      staticUnit,
      staticUnit.movement,
      { collided: true, type: 'building', tileX: 2, tileY: 1, building: mapGrid[1][2].building },
      46,
      32,
      mapGrid,
      occupancyMap,
      [staticUnit],
      []
    )

    applyUnitCollisionResponse(
      unitUnit,
      unitUnit.movement,
      {
        collided: true,
        type: 'unit',
        other: otherUnit,
        data: {
          normalX: 1,
          normalY: 0,
          overlap: 10,
          unitSpeed: 1.2,
          otherSpeed: 0
        }
      },
      [unitUnit, otherUnit],
      [],
      null,
      mapGrid,
      occupancyMap,
      []
    )

    const staticDisplacement = 32 - staticUnit.x
    const unitDisplacement = 32 - unitUnit.x

    expect(staticDisplacement).toBeGreaterThan(0)
    expect(unitDisplacement).toBeGreaterThan(0)
    expect(staticDisplacement).toBeLessThan(unitDisplacement)
    expect(Math.abs(staticUnit.movement.staticCollisionForce.x)).toBeLessThanOrEqual(staticUnit.movement.currentSpeed)
    expect(staticDisplacement).toBeLessThanOrEqual(staticUnit.movement.currentSpeed)
  })

  it('[U03031] feeds stored static repulsion back through collision avoidance as a decaying force field', () => {
    const mapGrid = createMapGrid()
    const occupancyMap = createOccupancyMap()
    const unit = {
      id: 'tank-force',
      type: 'tank_v1',
      owner: 'player1',
      x: 32,
      y: 32,
      movement: {
        velocity: { x: 1.2, y: 0 },
        targetVelocity: { x: 1.2, y: 0 },
        currentSpeed: 1.2
      }
    }

    mapGrid[1][2].building = { id: 'wall-3', type: 'concreteWall', owner: 'enemy' }

    applyStaticObstacleCollisionResponse(
      unit,
      unit.movement,
      { collided: true, type: 'building', tileX: 2, tileY: 1, building: mapGrid[1][2].building },
      46,
      32,
      mapGrid,
      occupancyMap,
      [unit],
      []
    )

    const firstAvoidance = calculateCollisionAvoidance(unit, [unit], mapGrid, occupancyMap)
    const secondAvoidance = calculateCollisionAvoidance(unit, [unit], mapGrid, occupancyMap)

    expect(firstAvoidance.x).toBeLessThan(0)
    expect(Math.abs(secondAvoidance.x)).toBeLessThan(Math.abs(firstAvoidance.x))
  })

  it('[U03032] queues a one-tile yield move for an idle friendly unit when it gets pushed', () => {
    const mapGrid = createMapGrid()
    const occupancyMap = createOccupancyMap()

    const pusher = {
      id: 'tank-pusher',
      type: 'tank_v1',
      owner: 'player1',
      x: 32,
      y: 32,
      movement: {
        velocity: { x: 1.5, y: 0 },
        targetVelocity: { x: 1.5, y: 0 },
        currentSpeed: 1.5
      }
    }

    const pushed = {
      id: 'tank-pushed',
      type: 'tank_v1',
      owner: 'player1',
      x: 64,
      y: 32,
      health: 100,
      path: [],
      moveTarget: null,
      movement: {
        velocity: { x: 0, y: 0 },
        targetVelocity: { x: 0, y: 0 },
        currentSpeed: 0
      }
    }

    applyUnitCollisionResponse(
      pusher,
      pusher.movement,
      {
        collided: true,
        type: 'unit',
        other: pushed,
        data: {
          normalX: 1,
          normalY: 0,
          overlap: 8,
          unitSpeed: 1.5,
          otherSpeed: 0
        }
      },
      [pusher, pushed],
      [],
      null,
      mapGrid,
      occupancyMap,
      []
    )

    expect(pushed.moveTarget).toEqual({ x: 3, y: 1 })
    expect(pushed.path).toEqual([{ x: 3, y: 1 }])
  })

  it('[U03033] does not queue a yield move when the pushed unit already has a move target', () => {
    const mapGrid = createMapGrid()
    const occupancyMap = createOccupancyMap()

    const pusher = {
      id: 'tank-pusher-2',
      type: 'tank_v1',
      owner: 'player1',
      x: 32,
      y: 32,
      movement: {
        velocity: { x: 1.5, y: 0 },
        targetVelocity: { x: 1.5, y: 0 },
        currentSpeed: 1.5
      }
    }

    const pushed = {
      id: 'tank-pushed-2',
      type: 'tank_v1',
      owner: 'player1',
      x: 64,
      y: 32,
      health: 100,
      path: [{ x: 4, y: 1 }],
      moveTarget: { x: 4, y: 1 },
      movement: {
        velocity: { x: 0, y: 0 },
        targetVelocity: { x: 0, y: 0 },
        currentSpeed: 0
      }
    }

    applyUnitCollisionResponse(
      pusher,
      pusher.movement,
      {
        collided: true,
        type: 'unit',
        other: pushed,
        data: {
          normalX: 1,
          normalY: 0,
          overlap: 8,
          unitSpeed: 1.5,
          otherSpeed: 0
        }
      },
      [pusher, pushed],
      [],
      null,
      mapGrid,
      occupancyMap,
      []
    )

    expect(pushed.moveTarget).toEqual({ x: 4, y: 1 })
    expect(pushed.path).toEqual([{ x: 4, y: 1 }])
  })

  it('[U03034] queues yield move when the pusher is remote-controlled even if slower', () => {
    const mapGrid = createMapGrid()
    const occupancyMap = createOccupancyMap()

    const pusher = {
      id: 'tank-pusher-rc',
      type: 'tank_v1',
      owner: 'player1',
      remoteControlActive: true,
      x: 32,
      y: 32,
      movement: {
        velocity: { x: 0.3, y: 0 },
        targetVelocity: { x: 0.3, y: 0 },
        currentSpeed: 0.3
      }
    }

    const pushed = {
      id: 'tank-pushed-rc',
      type: 'tank_v1',
      owner: 'player1',
      x: 64,
      y: 32,
      health: 100,
      path: [],
      moveTarget: null,
      movement: {
        velocity: { x: 1.2, y: 0 },
        targetVelocity: { x: 1.2, y: 0 },
        currentSpeed: 1.2
      }
    }

    applyUnitCollisionResponse(
      pusher,
      pusher.movement,
      {
        collided: true,
        type: 'unit',
        other: pushed,
        data: {
          normalX: 1,
          normalY: 0,
          overlap: 8,
          unitSpeed: 0.3,
          otherSpeed: 1.2
        }
      },
      [pusher, pushed],
      [],
      null,
      mapGrid,
      occupancyMap,
      []
    )

    expect(pushed.moveTarget).toEqual({ x: 3, y: 1 })
    expect(pushed.path).toEqual([{ x: 3, y: 1 }])
  })
})

describe('naval image-footprint collision', () => {
  function createWaterGrid(width = 30, height = 20) {
    return Array.from({ length: height }, () =>
      Array.from({ length: width }, () => ({ type: 'water', building: null, seedCrystal: false })))
  }

  function createShip(id, type, x, y, direction = 0) {
    return {
      id, type, isNaval: true, owner: 'player1', health: 100,
      x, y, direction,
      movement: { velocity: { x: 0, y: 0 }, targetVelocity: { x: 0, y: 0 }, currentSpeed: 0 }
    }
  }

  it('[U03035] uses quadtree candidates and oriented hull width to reject overlapping parallel ships', () => {
    const mapGrid = createWaterGrid()
    const first = createShip('first', 'destroyer', 10 * 32, 8 * 32)
    const second = createShip('second', 'destroyer', 10 * 32, 8 * 32 + 25)
    initSpatialQuadtree(30 * 32, 20 * 32)
    rebuildSpatialQuadtree([first, second])

    const collision = checkUnitCollision(first, mapGrid, [], [first, second])

    expect(collision.type).toBe('unit')
    expect(collision.other).toBe(second)
  })

  it('[U03036] rejects a carrier position when its bow footprint crosses the shoreline', () => {
    const mapGrid = createWaterGrid()
    for (let y = 0; y < mapGrid.length; y++) mapGrid[y][3].type = 'land'
    const carrier = createShip('carrier', 'aircraftCarrier', 6 * 32, 8 * 32, Math.PI)
    initSpatialQuadtree(30 * 32, 20 * 32)
    rebuildSpatialQuadtree([carrier])

    expect(checkUnitCollision(carrier, mapGrid, [], [carrier]).type).toBe('terrain')
  })

  it('[U03037] allows a ferry hull to overlap the coast only during an active transport approach', () => {
    const mapGrid = createWaterGrid()
    for (let y = 0; y < mapGrid.length; y++) mapGrid[y][3].type = 'land'
    const ferry = {
      ...createShip('ferry', 'vehicleFerry', 4 * 32, 8 * 32, Math.PI),
      pendingLoadRendezvous: { desiredCenterX: 4.5 * 32, desiredCenterY: 8.5 * 32 },
      pendingLoadUnitIds: ['tank']
    }
    initSpatialQuadtree(30 * 32, 20 * 32)
    rebuildSpatialQuadtree([ferry])

    expect(checkUnitCollision(ferry, mapGrid, [], [ferry]).collided).toBe(false)
    expect(resolveNavalShoreOverlap(ferry, mapGrid)).toBe(false)

    ferry.pendingLoadRendezvous = null
    expect(checkUnitCollision(ferry, mapGrid, [], [ferry]).type).toBe('terrain')
  })

  it('[U03038] pushes a rotated capital ship to the nearest clear-water hull position', () => {
    const mapGrid = createWaterGrid()
    for (let y = 0; y < mapGrid.length; y++) {
      for (let x = 0; x <= 3; x++) mapGrid[y][x].type = 'land'
    }
    const carrier = createShip('carrier', 'aircraftCarrier', 6 * 32, 8 * 32, Math.PI)
    const originalX = carrier.x
    initSpatialQuadtree(30 * 32, 20 * 32)
    rebuildSpatialQuadtree([carrier])

    expect(checkUnitCollision(carrier, mapGrid, [], [carrier]).type).toBe('terrain')
    expect(resolveNavalShoreOverlap(carrier, mapGrid)).toBe(true)
    expect(carrier.x).toBeGreaterThan(originalX)
    expect(carrier.tileX).toBe(Math.floor((carrier.x + 16) / 32))
    expect(checkUnitCollision(carrier, mapGrid, [], [carrier]).collided).toBe(false)
  })

  it('[U03039] does not collide or steer a carrier away from aircraft on its deck', () => {
    const mapGrid = createWaterGrid()
    const carrier = createShip('carrier', 'aircraftCarrier', 10 * 32, 8 * 32)
    const f35 = {
      id: 'deck-f35',
      type: 'f35',
      isAirUnit: true,
      owner: 'player1',
      health: 100,
      x: carrier.x + 6,
      y: carrier.y + 4,
      flightState: 'grounded',
      carrierId: carrier.id,
      carrierOperation: { state: 'parked', carrierId: carrier.id },
      movement: { velocity: { x: 0, y: 0 }, targetVelocity: { x: 0, y: 0 }, currentSpeed: 0 }
    }
    initSpatialQuadtree(30 * 32, 20 * 32)
    rebuildSpatialQuadtree([carrier, f35])

    expect(checkUnitCollision(carrier, mapGrid, [], [carrier, f35]).collided).toBe(false)
    expect(calculateCollisionAvoidance(carrier, [carrier, f35], mapGrid, [])).toEqual({ x: 0, y: 0 })
  })
})

describe('ordinary friendly traffic local passing', () => {
  const traffic = (id, x, y, vx, vy, owner = 'player1', moving = true) => ({
    id, type: 'harvester', x, y, owner, health: 100,
    movement: { isMoving: moving, targetVelocity: { x: vx, y: vy }, velocity: { x: vx, y: vy }, currentSpeed: Math.hypot(vx, vy) },
    path: [{ x: 16, y: 8 }], moveTarget: { x: 16, y: 8 }
  })
  const forces = (units, grid = createMapGrid(20, 20)) => {
    initSpatialQuadtree(640, 640)
    rebuildSpatialQuadtree(units)
    const occupancy = createOccupancyMap(20, 20)
    return units.map(unit => calculateCollisionAvoidance(unit, units, grid, occupancy))
  }
  it('[U09273] starts reciprocal passing before contact, leaves route records untouched, and is deterministic', () => {
    const a = traffic('a', 100, 160, 1, 0), b = traffic('b', 150, 160, -1, 0)
    const path = JSON.stringify([a.path, b.path, a.moveTarget, b.moveTarget])
    const result = forces([a, b])
    expect(result[0].y).toBeGreaterThan(0)
    expect(result[1].y).toBeLessThan(0)
    expect(result[0].y).toBeCloseTo(-result[1].y)
    expect(Math.hypot(1 + result[0].x, result[0].y)).toBeCloseTo(1)
    expect(forces([a, b])).toEqual(result)
    expect(JSON.stringify([a.path, b.path, a.moveTarget, b.moveTarget])).toBe(path)
  })
  it('[U09276] lets two synthetic ordinary vehicles pass without oscillating or editing routes', () => {
    const a = traffic('a', 100, 160, 1, 0), b = traffic('b', 162, 160, -1, 0)
    let minGap = Infinity
    let signFlips = 0
    let previousSign = 0
    const grid = createMapGrid(20, 20)
    const occupancy = createOccupancyMap(20, 20)
    initSpatialQuadtree(640, 640)
    const path = JSON.stringify([a.path, b.path, a.moveTarget, b.moveTarget])
    for (let frame = 0; frame < 60; frame++) {
      rebuildSpatialQuadtree([a, b])
      const sample = [a, b].map(unit => calculateCollisionAvoidance(unit, [a, b], grid, occupancy))
      for (let i = 0; i < 2; i++) {
        const unit = [a, b][i]
        const velocity = unit.movement.velocity
        velocity.x += (unit.movement.targetVelocity.x + sample[i].x - velocity.x) * 0.15
        velocity.y += (unit.movement.targetVelocity.y + sample[i].y - velocity.y) * 0.15
        unit.x += velocity.x
        unit.y += velocity.y
      }
      minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.y - b.y))
      const sign = Math.abs(a.movement.velocity.y) > 0.01 ? Math.sign(a.movement.velocity.y) : 0
      if (sign && previousSign && sign !== previousSign) signFlips++
      if (sign) previousSign = sign
    }
    expect(a.x).toBeGreaterThan(b.x)
    expect(minGap).toBeGreaterThanOrEqual(24)
    expect(signFlips).toBe(0)
    expect(JSON.stringify([a.path, b.path, a.moveTarget, b.moveTarget])).toBe(path)
  })
  it('[U09274] leaves parallel, stationary and different-owner traffic unchanged outside old repulsion range', () => {
    const a = traffic('a', 100, 160, 1, 0)
    for (const b of [traffic('parallel', 150, 160, 1, 0), traffic('stationary', 150, 160, 0, 0, 'player1', false), traffic('other', 150, 160, -1, 0, 'player2')]) {
      expect(forces([a, b])).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }])
    }
  })
  it('[U09275] nudges crossing ordinary traffic and does not steer a vehicle into a blocked side lane', () => {
    const a = traffic('a', 96, 160, 1, 0), b = traffic('b', 132, 124, 0, 1)
    const crossing = forces([a, b])
    expect(Math.abs(crossing[0].y)).toBeGreaterThan(0)
    expect(Math.abs(crossing[1].x)).toBeGreaterThan(0)
    const narrow = createMapGrid(20, 20)
    for (let x = 0; x < 20; x++) { narrow[4][x].type = 'rock'; narrow[6][x].type = 'rock' }
    const left = traffic('left', 96, 160, 1, 0), right = traffic('right', 146, 160, -1, 0)
    expect(forces([left, right], narrow)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }])
  })
})

describe('Ordinary friendly ground parking contacts', () => {
  const ordinaryVehicle = (id, x, y) => ({
    id, owner: 'player1', type: 'harvester', health: 100, x, y,
    path: [], tileX: Math.floor((x + 16) / 32), tileY: Math.floor((y + 16) / 32),
    movement: { velocity: { x: 0, y: 0 }, targetVelocity: { x: 0, y: 0 }, currentSpeed: 0 }
  })

  it('[U99803] detects and separates exactly coincident friendly parked vehicles', () => {
    const map = createMapGrid(12, 12)
    const occupancy = createOccupancyMap(12, 12)
    const a = ordinaryVehicle('a', 128, 128)
    const b = ordinaryVehicle('b', 128, 128)
    const units = [a, b]
    initSpatialQuadtree(384, 384)
    rebuildSpatialQuadtree(units)
    const index = new MovementCollisionIndex()
    index.rebuild(units, 12)
    const contact = checkUnitCollision(a, map, occupancy, units, [], index)
    expect(contact).toMatchObject({ collided: true, type: 'unit', other: b })
    expect(Number.isFinite(contact.data.normalX)).toBe(true)
    applyUnitCollisionResponse(a, a.movement, contact, units, [], null, map, occupancy, [], index)
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(24 - 0.001)
  })

  it('[U99804] detects a friendly vehicle moved into the path after the frame-start snapshot', () => {
    const map = createMapGrid(12, 12)
    const a = ordinaryVehicle('a', 128, 128)
    const b = { ...ordinaryVehicle('b', 224, 128), type: 'serviceCart' }
    const units = [a, b]
    initSpatialQuadtree(384, 384)
    rebuildSpatialQuadtree(units)
    const index = new MovementCollisionIndex()
    index.rebuild(units, 12)
    b.x = 133
    index.update(b)
    expect(checkUnitCollision(a, map, createOccupancyMap(12, 12), units, [], index)).toMatchObject({
      collided: true, type: 'unit', other: b
    })
  })
})

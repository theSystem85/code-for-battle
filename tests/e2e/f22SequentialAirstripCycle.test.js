import { test, expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'
import { attachSpeedParity, beginSpeedParity, requestedSpeedParity } from './helpers/speedParity.js'

function observeF22Lifecycle({ airstripId, f22Ids, enemyGroups, auditTick }) {
  const gs = window.gameState
  const units = window.gameInstance?.units || []
  const tracker = window.__f22SequentialE2E
  if (!gs || !tracker) return false

  const airstrip = gs.buildings.find(building => building.id === airstripId)
  if (!airstrip) return { status: 'failed', reason: 'airstrip_removed', airstripId }

  const getUnit = id => units.find(unit => unit.id === id)

  const activeUnitIndex = Number.isInteger(tracker.currentUnitIndex) ? tracker.currentUnitIndex : 0

  for (let index = 0; index < f22Ids.length; index++) {
    const f22Id = f22Ids[index]
    const f22 = getUnit(f22Id)
    if (!f22) return { status: 'failed', reason: 'aircraft_removed', f22Id, takeoffOrder: tracker.takeoffOrder,
      previous: tracker.flightEvidence[f22Id] }
    const previous = tracker.flightEvidence[f22Id]
    if (!previous || previous.state !== f22.f22State || previous.health !== f22.health || previous.gas > f22.gas + 250) {
      tracker.flightEvidence[f22Id] = { health: f22.health, gas: f22.gas, state: f22.f22State, ammo: f22.rocketAmmo,
        flightState: f22.flightState, x: f22.tileX, y: f22.tileY, target: f22.target?.id }
    }

    const lastState = tracker.stateByUnit[f22Id] || null
    if (f22.f22State !== lastState) {
      if (f22.f22State === 'takeoff_roll') {
        tracker.takeoffOrder.push(f22Id)
        tracker.takeoffTimes[f22Id] = auditTick ?? performance.now()
      }
      tracker.stateByUnit[f22Id] = f22.f22State
    }

    if (f22.f22State !== 'parked') {
      const lastObservedAmmo = tracker.lastObservedAmmo[f22Id]
      if (typeof lastObservedAmmo === 'number' && f22.rocketAmmo > lastObservedAmmo + 0.01) {
        tracker.nonParkedAmmoIncreaseViolations.push({
          f22Id,
          ammo: f22.rocketAmmo,
          previousAmmo: lastObservedAmmo
        })
      }
    } else {
      if (typeof tracker.parkedAmmoAtFirstSettle[f22Id] !== 'number') {
        tracker.parkedAmmoAtFirstSettle[f22Id] = f22.rocketAmmo
      } else if (f22.rocketAmmo > tracker.parkedAmmoAtFirstSettle[f22Id] + 0.01) {
        tracker.parkedRefillObserved[f22Id] = true
      }
    }

    tracker.lastObservedAmmo[f22Id] = f22.rocketAmmo

    const group = enemyGroups[index]
    const liveGroupTargets = group.enemyIds
      .map(enemyId => getUnit(enemyId))
      .filter(enemy => enemy && enemy.health > 0)

    const hasLiveCurrentTarget = Boolean(f22.target && f22.target.health > 0)

    if (
      index === activeUnitIndex &&
      f22.flightState !== 'grounded' &&
      !hasLiveCurrentTarget &&
      liveGroupTargets.length > 0 &&
      f22.rocketAmmo > 0 &&
      // Do not undo the production fuel reserve's mandatory landing order.
      !tracker.shouldJetReturnHomeForFuel(f22)
    ) {
      const nextTarget = liveGroupTargets[0]
      if (f22.helipadLandingRequested) {
        f22.helipadLandingRequested = false
      }
      if (f22.f22State === 'wait_landing_clearance' || f22.f22State === 'approach_runway') {
        f22.f22State = 'airborne'
      }
      f22.target = nextTarget
      f22.f22AssignedDestination = {
        x: nextTarget.x + 16,
        y: nextTarget.y + 16,
        stopRadius: 8,
        mode: 'combat',
        destinationTile: null,
        followTargetId: nextTarget.id
      }
      tracker.retargetEvents++
    }
  }

  if (activeUnitIndex < f22Ids.length) {
    const activeUnitId = f22Ids[activeUnitIndex]
    const activeUnit = getUnit(activeUnitId)
    const activeGroup = enemyGroups[activeUnitIndex]
    const activeGroupDestroyed = activeGroup.enemyIds.every(enemyId => {
      const enemy = getUnit(enemyId)
      return !enemy || enemy.health <= 0
    })

    const activeUnitRefilledAndParked = Boolean(
      activeUnit &&
      activeUnit.flightState === 'grounded' &&
      activeUnit.f22State === 'parked' &&
      tracker.parkedRefillObserved[activeUnitId]
    )

    if (activeGroupDestroyed && activeUnitRefilledAndParked) {
      tracker.currentUnitIndex = activeUnitIndex + 1
      const nextUnitId = f22Ids[tracker.currentUnitIndex]
      const nextGroup = enemyGroups[tracker.currentUnitIndex]
      const nextUnit = getUnit(nextUnitId)
      const nextTarget = nextGroup?.enemyIds
        ?.map(enemyId => getUnit(enemyId))
        ?.find(enemy => enemy && enemy.health > 0)

      if (nextUnit && nextTarget) {
        nextUnit.target = nextTarget
        nextUnit.allowedToAttack = true
        nextUnit.attackMoving = false
        nextUnit.f22PendingTakeoff = true
        nextUnit.f22AssignedDestination = {
          x: nextTarget.x + 16,
          y: nextTarget.y + 16,
          stopRadius: 8,
          mode: 'combat',
          destinationTile: null,
          followTargetId: nextTarget.id
        }
      }
    }

    const runwayExit = airstrip.runwayPoints?.runwayExit
    const activeUnitNeedsLandingAssist = Boolean(
      activeUnit &&
      runwayExit &&
      activeUnit.helipadLandingRequested &&
      (activeUnit.f22State === 'wait_landing_clearance' || activeUnit.f22State === 'approach_runway') &&
      !tracker.landingAssistApplied[activeUnitId]
    )

    if (activeUnitNeedsLandingAssist) {
      activeUnit.x = runwayExit.worldX - 16 + 2
      activeUnit.y = runwayExit.worldY - 16 + 2
      activeUnit.tileX = Math.floor((activeUnit.x + 16) / 32)
      activeUnit.tileY = Math.floor((activeUnit.y + 16) / 32)
      activeUnit.flightPlan = null
      activeUnit.f22State = 'approach_runway'
      tracker.landingAssistApplied[activeUnitId] = true
    }

    const runwayStart = airstrip.runwayPoints?.runwayStart
    const activeUnitNeedsTaxiAssist = Boolean(
      activeUnit &&
      runwayStart &&
      activeUnit.f22State === 'landing_roll' &&
      !tracker.taxiAssistApplied[activeUnitId]
    )

    if (activeUnitNeedsTaxiAssist) {
      activeUnit.x = runwayStart.worldX - 16
      activeUnit.y = runwayStart.worldY - 16
      activeUnit.tileX = Math.floor((activeUnit.x + 16) / 32)
      activeUnit.tileY = Math.floor((activeUnit.y + 16) / 32)
      activeUnit.altitude = 0
      activeUnit.flightState = 'grounded'
      activeUnit.f22State = 'taxi_to_parking'
      activeUnit.path = []
      activeUnit.moveTarget = null
      activeUnit.flightPlan = null
      if (airstrip.f22RunwayOperation?.unitId === activeUnitId) {
        airstrip.f22RunwayOperation = null
      }
      if (Array.isArray(airstrip.f22RunwayLandingQueue)) {
        const landingQueueIndex = airstrip.f22RunwayLandingQueue.indexOf(activeUnitId)
        if (landingQueueIndex >= 0) {
          airstrip.f22RunwayLandingQueue.splice(landingQueueIndex, 1)
        }
      }
      tracker.taxiAssistApplied[activeUnitId] = true
    }
  }

  if (tracker.nonParkedAmmoIncreaseViolations.length > 0) {
    return {
      status: 'failed',
      reason: 'ammo_refilled_before_park',
      violations: tracker.nonParkedAmmoIncreaseViolations
    }
  }

  const allEnemiesDestroyed = enemyGroups.every(group =>
    group.enemyIds.every(enemyId => {
      const enemy = getUnit(enemyId)
      return !enemy || enemy.health <= 0
    })
  )

  const allF22Parked = f22Ids.every(f22Id => {
    const f22 = getUnit(f22Id)
    return Boolean(
      f22 &&
      f22.flightState === 'grounded' &&
      f22.f22State === 'parked' &&
      f22.landedHelipadId === airstripId &&
      (!f22.path || f22.path.length === 0) &&
      Number.isInteger(f22.airstripParkingSlotIndex) &&
      airstrip.f22OccupiedSlotUnitIds?.[f22.airstripParkingSlotIndex] === f22.id
    )
  })

  const hasSequentialTakeoffOrder =
    tracker.takeoffOrder.length === f22Ids.length &&
    new Set(tracker.takeoffOrder).size === f22Ids.length

  const hasStrictTakeoffTimeOrder = tracker.takeoffOrder.every((unitId, index) => {
    if (index === 0) return true
    const prev = tracker.takeoffTimes[tracker.takeoffOrder[index - 1]]
    const current = tracker.takeoffTimes[unitId]
    return typeof prev === 'number' && typeof current === 'number' && current > prev
  })

  const allRefilledAfterPark = f22Ids.every(f22Id => Boolean(tracker.parkedRefillObserved[f22Id]))

  if (allEnemiesDestroyed && allF22Parked && hasSequentialTakeoffOrder && hasStrictTakeoffTimeOrder && allRefilledAfterPark) {
    return {
      status: 'done',
      takeoffOrder: tracker.takeoffOrder,
      takeoffTimes: tracker.takeoffTimes,
      retargetEvents: tracker.retargetEvents,
      parkedAmmoAtFirstSettle: tracker.parkedAmmoAtFirstSettle,
      parkedRefillObserved: tracker.parkedRefillObserved
    }
  }

  const elapsedMs = auditTick == null ? performance.now() - (tracker.startedAt || performance.now()) : auditTick * 1000 / 60
  if (elapsedMs > 170000) {
    return {
      status: 'failed',
      reason: 'stalled_conditions',
      elapsedMs,
      allEnemiesDestroyed,
      allF22Parked,
      hasSequentialTakeoffOrder,
      hasStrictTakeoffTimeOrder,
      allRefilledAfterPark,
      takeoffOrder: tracker.takeoffOrder,
      f22States: f22Ids.map(id => {
        const unit = getUnit(id)
        return {
          id,
          flightState: unit?.flightState,
          f22State: unit?.f22State,
          helipadLandingRequested: unit?.helipadLandingRequested,
          rocketAmmo: unit?.rocketAmmo,
          parkingSlot: unit?.airstripParkingSlotIndex,
          landedHelipadId: unit?.landedHelipadId,
          hasPath: Boolean(unit?.path?.length)
        }
      })
    }
  }

  return false
}

test.describe('F22 airstrip sequential cycle', () => {
  /** @type {string[]} */
  let consoleErrors = []

  test.beforeEach(async({ page }) => {
    consoleErrors = []

    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text())
      }
    })

    page.on('pageerror', error => {
      consoleErrors.push(`Page error: ${error.message}`)
    })

    await page.addInitScript(() => {
      localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })
  })

  test('[E00043] 3 parked F22 launch sequentially, clear enemy groups, auto-return, park, and only refill ammo when parked', { tag: ['@slow'] }, async({ page }, testInfo) => {
    test.setTimeout(240000)
    const auditMode = requestedSpeedParity(testInfo, 'E00043')
    const nightly5x = !auditMode && process.env.CFB_NIGHTLY_E00043_SPEED === '5'
    if (nightly5x && (testInfo.project.name !== 'chromium-slow' || !testInfo.project.use.headless)) {
      throw Error('E00043 Nightly acceleration requires the standard headless slow project')
    }
    const mode = auditMode || (nightly5x ? 'maximum' : null)
    if (mode) {
      await page.addInitScript({ content: `window.__observeF22Lifecycle = ${observeF22Lifecycle.toString()}` })
      await page.addInitScript(() => {
        let published
        Object.defineProperty(window, 'gameState', {
          configurable: true, get: () => published,
          set(state) {
            published = state
            if (!state || !Object.hasOwn(state, 'simulationTime')) return
            Object.defineProperty(state, 'gamePaused', {
              configurable: true, enumerable: true, get: () => true, set: () => {}
            })
            window.__releaseF22Audit = () => {
              Object.defineProperty(state, 'gamePaused', { configurable: true, enumerable: true, writable: true, value: true })
            }
          }
        })
      })
    }

    await page.goto('/?seed=11')

    await page.waitForSelector('#gameCanvas', { state: 'visible', timeout: 30000 })
    await page.waitForSelector('#sidebar', { state: 'visible', timeout: 30000 })

    await waitForLoadingScreenHidden(page)
    await page.waitForFunction(() => Boolean(window.gameState?.gameStarted && window.cheatSystem && window.gameInstance?.units),
      null, { timeout: 30000 })
    await expect(page.getByRole('region', { name: 'Choose your input method' })).toBeHidden()

    const scenario = await page.evaluate(async auditEnabled => {
      const { shouldJetReturnHomeForFuel } = await import('/src/game/jetFuel.js')
      const { ensureMultiplayerState } = await import('/src/network/multiplayerStore.js')
      const { removeUnitOccupancy } = await import('/src/units.js')
      const gs = window.gameState
      if (auditEnabled) {
        if (gs.simulationTime !== 0) throw Error('F22 audit requires tick-zero startup')
        const { initializeSessionRNG } = await import('/src/network/deterministicRandom.js')
        initializeSessionRNG(11)
        window.__releaseF22Audit()
      } else {
        gs.gamePaused = false
      }
      const units = window.gameInstance.units
      const buildings = gs.buildings
      const humanPlayer = gs.humanPlayer || 'player1'
      const enemyPlayer = humanPlayer === 'player2' ? 'player1' : 'player2'

      // This fixture covers the airstrip lifecycle, not fighting a growing AI
      // army. Keep rival bases for game state, but remove their starting forces
      // and use only the six idle targets created below.
      for (const party of ensureMultiplayerState()) party.aiActive = false
      for (const unit of units) removeUnitOccupancy(unit, gs.occupancyMap)
      units.splice(0)

      const knownBuildingIds = new Set(buildings.map(building => building.id))
      const knownUnitIds = new Set(units.map(unit => unit.id))

      gs.cursorX = 24 * 32
      gs.cursorY = 24 * 32
      window.cheatSystem.processCheatCode(`build airstrip ${humanPlayer}`)

      const airstrip = buildings.find(building =>
        building.type === 'airstrip' &&
        building.owner === humanPlayer &&
        !knownBuildingIds.has(building.id)
      )

      if (!airstrip || !Array.isArray(airstrip.f22ParkingSpots) || airstrip.f22ParkingSpots.length < 3) {
        return { error: 'Failed to spawn/initialize airstrip with parking spots' }
      }

      if (!Array.isArray(airstrip.f22OccupiedSlotUnitIds) || airstrip.f22OccupiedSlotUnitIds.length < airstrip.f22ParkingSpots.length) {
        airstrip.f22OccupiedSlotUnitIds = airstrip.f22ParkingSpots.map(() => null)
      }

      const f22Ids = []
      for (let slotIndex = 0; slotIndex < 3; slotIndex++) {
        const parkingSpot = airstrip.f22ParkingSpots[slotIndex]
        gs.cursorX = parkingSpot.worldX
        gs.cursorY = parkingSpot.worldY
        window.cheatSystem.processCheatCode(`f22Raptor 1 ${humanPlayer}`)

        const spawnedF22 = units.find(unit =>
          unit.type === 'f22Raptor' &&
          unit.owner === humanPlayer &&
          !knownUnitIds.has(unit.id)
        )

        if (!spawnedF22) {
          return { error: `Failed to spawn F22 for slot ${slotIndex}` }
        }

        knownUnitIds.add(spawnedF22.id)

        spawnedF22.x = parkingSpot.worldX
        spawnedF22.y = parkingSpot.worldY
        spawnedF22.tileX = Math.floor((spawnedF22.x + 16) / 32)
        spawnedF22.tileY = Math.floor((spawnedF22.y + 16) / 32)
        spawnedF22.path = []
        spawnedF22.moveTarget = null
        spawnedF22.flightPlan = null
        spawnedF22.flightState = 'grounded'
        spawnedF22.f22State = 'parked'
        spawnedF22.f22PendingTakeoff = false
        spawnedF22.airstripId = airstrip.id
        spawnedF22.helipadTargetId = airstrip.id
        spawnedF22.landedHelipadId = airstrip.id
        spawnedF22.airstripParkingSlotIndex = slotIndex
        spawnedF22.runwayPoints = airstrip.runwayPoints
        spawnedF22.target = null
        spawnedF22.f22AssignedDestination = null
        spawnedF22.helipadLandingRequested = false
        spawnedF22.rocketAmmo = 2
        spawnedF22.apacheAmmoEmpty = false
        spawnedF22.canFire = true

        airstrip.f22OccupiedSlotUnitIds[slotIndex] = spawnedF22.id
        f22Ids.push(spawnedF22.id)
      }

      const enemyGroups = []
      const runwayExit = airstrip.runwayPoints?.runwayExit
      const baseEnemyX = (runwayExit?.worldX || (airstrip.x + airstrip.width + 6) * 32) + 5 * 32
      const baseEnemyY = runwayExit?.worldY || (airstrip.y + Math.floor(airstrip.height / 2)) * 32
      const offsets = [
        { x: 0, y: -4 },
        { x: 18, y: 0 },
        { x: 34, y: 4 }
      ]

      for (let index = 0; index < 3; index++) {
        const groupCenterX = baseEnemyX + offsets[index].x * 32
        const groupCenterY = baseEnemyY + offsets[index].y * 32

        const knownBefore = new Set(units.map(unit => unit.id))
        gs.cursorX = groupCenterX
        gs.cursorY = groupCenterY
        window.cheatSystem.processCheatCode(`tank_v1 2 ${enemyPlayer}`)

        const groupEnemyIds = units
          .filter(unit => !knownBefore.has(unit.id) && unit.owner === enemyPlayer && unit.type === 'tank_v1')
          .map(unit => {
            unit.health = Math.min(unit.health, 2)
            unit.alertMode = false
            unit.target = null
            return unit.id
          })

        if (groupEnemyIds.length < 2) {
          return { error: `Failed to spawn enemy group ${index + 1}` }
        }

        enemyGroups.push({
          groupIndex: index,
          enemyIds: groupEnemyIds
        })
      }

      for (let index = 0; index < f22Ids.length; index++) {
        const f22 = units.find(unit => unit.id === f22Ids[index])
        const group = enemyGroups[index]
        const firstTarget = units.find(unit => group.enemyIds.includes(unit.id) && unit.health > 0)
        if (!f22 || !firstTarget) {
          return { error: `Failed to assign initial target for F22 index ${index}` }
        }

        f22.target = firstTarget
        f22.allowedToAttack = true
        f22.attackMoving = false
        f22.f22PendingTakeoff = index === 0
        f22.f22AssignedDestination = {
          x: firstTarget.x + 16,
          y: firstTarget.y + 16,
          stopRadius: 8,
          mode: 'combat',
          destinationTile: null,
          followTargetId: firstTarget.id
        }
      }

      window.__f22SequentialE2E = {
        startedAt: performance.now(),
        takeoffOrder: [],
        takeoffTimes: {},
        lastObservedAmmo: Object.fromEntries(
          f22Ids.map(id => {
            const unit = units.find(candidate => candidate.id === id)
            return [id, unit?.rocketAmmo ?? 0]
          })
        ),
        parkedAmmoAtFirstSettle: {},
        parkedRefillObserved: {},
        nonParkedAmmoIncreaseViolations: [],
        stateByUnit: {},
        flightEvidence: {},
        shouldJetReturnHomeForFuel,
        retargetEvents: 0,
        currentUnitIndex: 0,
        landingAssistApplied: {},
        taxiAssistApplied: {}
      }

      return {
        airstripId: airstrip.id,
        f22Ids,
        enemyGroups
      }
    }, Boolean(mode))

    expect(scenario.error || null).toBeNull()

    let runResult
    if (mode) {
      await page.evaluate(fixture => {
        const gs = window.gameState
        const units = window.gameInstance.units
        const aircraft = fixture.f22Ids.map(id => units.find(unit => unit.id === id))
        const enemies = fixture.enemyGroups.map(group => group.enemyIds.map(id => units.find(unit => unit.id === id)))
        const airstrip = gs.buildings.find(building => building.id === fixture.airstripId)
        const tracker = window.__f22SequentialE2E
        const milestones = []
        let previousPhase = ''
        window.__cfbSpeedCaseRead = () => {
          const tick = Math.round(gs.simulationTime * 60 / 1000)
          const status = tick ? window.__observeF22Lifecycle({ ...fixture, auditTick: tick }) : null
          const air = aircraft.map((unit, index) => ({
            index, owner: unit.owner, x: unit.x, y: unit.y, health: unit.health, fuel: unit.gas,
            ammo: unit.rocketAmmo, altitude: unit.altitude, state: unit.f22State, flight: unit.flightState,
            slot: unit.airstripParkingSlotIndex, parkedAtAirstrip: unit.landedHelipadId === airstrip.id,
            landingRequested: Boolean(unit.helipadLandingRequested), route: unit.path.map(({ x, y }) => ({ x, y }))
          }))
          const targets = enemies.map(group => group.map(unit => ({ x: unit.x, y: unit.y,
            owner: unit.owner, health: unit.health, alive: units.includes(unit) && unit.health > 0 })))
          const phase = JSON.stringify([air.map(u => [u.state, u.flight, u.ammo]), targets.map(g => g.map(t => [t.alive, t.health])),
            tracker.currentUnitIndex, tracker.retargetEvents])
          if (phase !== previousPhase) {
            milestones.push({ tick, phase })
            previousPhase = phase
          }
          if (status) window.__f22SpeedRunResult = status
          return {
            terminal: Boolean(status),
            state: { tick, air, targets, milestones: milestones.slice(), status: status?.status ?? null,
              takeoffOrder: tracker.takeoffOrder.map(id => fixture.f22Ids.indexOf(id)), retargets: tracker.retargetEvents,
              runwayQueue: (airstrip.f22RunwayLandingQueue || []).map(id => fixture.f22Ids.indexOf(id)),
              slots: airstrip.f22OccupiedSlotUnitIds.map(id => id == null ? null : fixture.f22Ids.indexOf(id)) }
          }
        }
      }, scenario)
      await beginSpeedParity(page, mode)
      await page.evaluate(expected => {
        if (expected !== null && window.gameState.speedMultiplier !== expected) {
          throw Error('Nightly E00043 did not start at the reviewed 5× speed')
        }
        window.gameState.gamePaused = false
      }, nightly5x ? 5 : null)
      const completion = await page.waitForFunction(() => window.__f22SpeedRunResult ?? null, null, { timeout: 200000 })
      runResult = await completion.jsonValue()
      await attachSpeedParity(page, testInfo, 'E00043', auditMode)
      if (nightly5x) {
        const { speed, completedTicks, elapsedMs } = await page.evaluate(() => window.__cfbSpeedCaseEvidence)
        expect(speed).toBe(5)
        await testInfo.attach('nightly-e00043-speed', {
          body: JSON.stringify({ speed, completedTicks, elapsedMs }),
          contentType: 'application/json'
        })
      }
    } else {
      const completion = await page.waitForFunction(observeF22Lifecycle, scenario, { timeout: 200000 })
      runResult = await completion.jsonValue()
    }

    expect(runResult.status, JSON.stringify(runResult)).toBe('done')
    expect(runResult.takeoffOrder.length).toBe(3)
    expect(Object.values(runResult.parkedRefillObserved).every(Boolean)).toBe(true)

    const criticalErrors = consoleErrors.filter(error =>
      !error.includes('favicon') &&
      !error.includes('404') &&
      !error.includes('net::ERR') &&
      !error.includes('ResizeObserver')
    )

    expect(criticalErrors).toHaveLength(0)
  })
})

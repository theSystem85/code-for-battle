import { test, expect } from '@playwright/test'

test.describe('F22 crash momentum and burning smoke', () => {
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
      localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })
  })

  test('[E00035] destroyed airborne F22 keeps forward movement and emits burning smoke before impact', async({ page }) => {
    test.setTimeout(120000)

    await page.goto('/?seed=11')
    await page.waitForSelector('#gameCanvas', { state: 'visible', timeout: 30000 })

    await page.waitForFunction(() => {
      const gs = window.gameState
      return Boolean(gs?.gameStarted && !gs.gamePaused && window.cheatSystem && window.gameInstance?.units)
    }, { timeout: 30000 })

    const setupResult = await page.evaluate(() => {
      const gs = window.gameState
      const units = window.gameInstance.units
      const humanPlayer = gs.humanPlayer || 'player1'
      const knownUnitIds = new Set(units.map(unit => unit.id))

      gs.cursorX = 24 * 32
      gs.cursorY = 24 * 32
      window.cheatSystem.processCheatCode(`f22Raptor 1 ${humanPlayer}`)

      const f22 = units.find(unit => unit.type === 'f22Raptor' && unit.owner === humanPlayer && !knownUnitIds.has(unit.id))
      if (!f22) return { error: 'Failed to spawn F22' }

      f22.flightState = 'airborne'
      f22.f22State = 'airborne'
      f22.altitude = Math.max(f22.maxAltitude || 0, 120)
      f22.direction = 0
      f22.rotation = 0
      f22.path = []
      f22.moveTarget = null
      f22.flightPlan = {
        x: f22.x + 600,
        y: f22.y,
        stopRadius: 8,
        mode: 'move'
      }
      f22.movement = f22.movement || {}
      f22.movement.velocity = { x: Math.max(f22.airCruiseSpeed || 3.5, 3.5), y: 0 }
      f22.movement.targetVelocity = { x: Math.max(f22.airCruiseSpeed || 3.5, 3.5), y: 0 }
      f22.movement.currentSpeed = Math.max(f22.airCruiseSpeed || 3.5, 3.5)
      f22.movement.isMoving = true

      window.__f22CrashE2E = {
        f22Id: f22.id,
        cruise: Math.max(f22.airCruiseSpeed || f22.speed || 1.2, 1.2),
        startX: f22.x,
        xPositions: [],
        sampleTimes: [],
        targetVelocities: [],
        crashDirectionSamples: [],
        smokeWithFireCount: 0,
        crashStartSeen: false,
        crashedSeen: false,
        finalAltitude: null,
        forwardTravelAtCrash: null
      }

      f22.health = 0
      return { ok: true }
    })

    expect(setupResult.error || null).toBeNull()

    const result = await page.waitForFunction(() => {
      const tracker = window.__f22CrashE2E
      const gs = window.gameState
      const units = window.gameInstance?.units || []
      if (!tracker || !gs) return false

      const unit = units.find(candidate => candidate.id === tracker.f22Id)
      window.__e2eDebug = {
        hasUnit: Boolean(unit),
        f22State: unit?.f22State || null,
        flightState: unit?.flightState || null,
        health: unit?.health,
        altitude: unit?.altitude,
        x: unit?.x,
        crashStartSeen: tracker.crashStartSeen,
        crashedSeen: tracker.crashedSeen,
        samples: tracker.xPositions.length,
        wrecks: Array.isArray(gs.unitWrecks) ? gs.unitWrecks.length : 0,
        queued: unit?.destructionQueuedAt || null,
        crashStartedAt: unit?.f22CrashStartedAt || null,
        sim: gs.simulationTime || 0
      }

      if (unit && unit.f22State === 'crashing') {
        tracker.crashStartSeen = true
        tracker.xPositions.push(unit.x)
        tracker.sampleTimes.push(performance.now())
        tracker.targetVelocities.push(unit.movement?.targetVelocity?.x || 0)
        tracker.crashDirectionSamples.push(unit.direction || 0)

        const smokeParticles = Array.isArray(gs.smokeParticles) ? gs.smokeParticles : []
        for (const particle of smokeParticles) {
          if (!particle || !particle.fireIntensity) continue
          if (particle.fireIntensity > 0.05) {
            tracker.smokeWithFireCount += 1
            break
          }
        }
      }

      if (unit && unit.f22State === 'crashed') {
        tracker.crashedSeen = true
        tracker.finalAltitude = unit.altitude
        tracker.forwardTravelAtCrash = unit.x - tracker.startX
      }

      tracker.polls = (tracker.polls || 0) + 1
      const wreckEarly = Array.isArray(gs.unitWrecks)
        ? gs.unitWrecks.find(candidate => candidate && candidate.sourceUnitId === tracker.f22Id)
        : null
      if (tracker.polls > 400 && !tracker.crashStartSeen && !tracker.crashedSeen && !wreckEarly) {
        return {
          failed: true,
          hasUnit: Boolean(unit),
          f22State: unit?.f22State || null,
          flightState: unit?.flightState || null,
          health: unit?.health ?? null,
          altitude: unit?.altitude ?? null,
          crashStartSeen: tracker.crashStartSeen,
          samples: tracker.xPositions.length,
          queued: unit?.destructionQueuedAt || null,
          crashStartedAt: unit?.f22CrashStartedAt || null,
          sim: gs.simulationTime || 0
        }
      }
      if (!tracker.crashedSeen && !wreckEarly) return false
      if (!tracker.crashedSeen && wreckEarly && tracker.crashStartSeen) {
        tracker.crashedSeen = true
        tracker.finalAltitude = 0
        tracker.forwardTravelAtCrash = (tracker.xPositions[tracker.xPositions.length - 1] || tracker.startX) - tracker.startX
      }
      if (!tracker.crashedSeen) return false

      const forwardTravel = typeof tracker.forwardTravelAtCrash === 'number'
        ? tracker.forwardTravelAtCrash
        : (unit ? unit.x - tracker.startX : 0)
      const minTargetVelocityX = tracker.targetVelocities.length > 0
        ? Math.min(...tracker.targetVelocities)
        : 0

      let monotonicForwardSamples = 0
      for (let i = 1; i < tracker.xPositions.length; i++) {
        if (tracker.xPositions[i] > tracker.xPositions[i - 1] + 0.01) {
          monotonicForwardSamples += 1
        }
      }

      const crashSpeedCap = (tracker.cruise || unit?.airCruiseSpeed || unit?.speed || 1.2) * 0.5
      const observedSpeeds = tracker.targetVelocities.map(speed => Math.abs(speed))
      const cappedSpeeds = observedSpeeds.filter(speed => speed <= crashSpeedCap + 0.05)
      const maxObservedCrashSpeed = cappedSpeeds.length > 0
        ? Math.max(...cappedSpeeds)
        : (observedSpeeds.length > 0 ? Math.max(...observedSpeeds) : 0)

      const wrecks = Array.isArray(gs.unitWrecks) ? gs.unitWrecks : []
      const wreck = wrecks.find(candidate => candidate && candidate.sourceUnitId === tracker.f22Id)
      if (!wreck) return false

      const finalCrashDirection = tracker.crashDirectionSamples.length > 0
        ? tracker.crashDirectionSamples[tracker.crashDirectionSamples.length - 1]
        : (unit?.direction || 0)
      const wrappedDiff = Math.atan2(Math.sin((wreck.direction || 0) - finalCrashDirection), Math.cos((wreck.direction || 0) - finalCrashDirection))
      const wreckDirectionDiff = Math.abs(wrappedDiff)

      return {
        crashStartSeen: tracker.crashStartSeen,
        forwardTravel,
        minTargetVelocityX,
        maxObservedCrashSpeed,
        crashSpeedCap,
        monotonicForwardSamples,
        totalCrashSamples: tracker.xPositions.length,
        smokeWithFireCount: tracker.smokeWithFireCount,
        lastState: 'crashed',
        finalAltitude: typeof tracker.finalAltitude === 'number' ? tracker.finalAltitude : 0,
        wreckDirectionDiff
      }
    }, { timeout: 20000 })

    const resolved = await result.jsonValue()
    expect(resolved.failed, JSON.stringify(resolved)).toBeFalsy()

    expect(resolved.crashStartSeen).toBe(true)
    expect(resolved.lastState).toBe('crashed')
    expect(resolved.finalAltitude).toBeLessThanOrEqual(0.5)
    expect(resolved.forwardTravel).toBeGreaterThan(120)
    expect(resolved.minTargetVelocityX).toBeGreaterThan(1)
    expect(resolved.maxObservedCrashSpeed).toBeLessThanOrEqual(resolved.crashSpeedCap + 0.05)
    expect(resolved.totalCrashSamples).toBeGreaterThan(6)
    expect(resolved.monotonicForwardSamples).toBeGreaterThanOrEqual(Math.floor(resolved.totalCrashSamples * 0.65))
    expect(resolved.smokeWithFireCount).toBeGreaterThan(0)
    expect(resolved.wreckDirectionDiff).toBeLessThanOrEqual(0.06)

    const criticalErrors = consoleErrors.filter(error =>
      !error.includes('favicon') &&
      !error.includes('404') &&
      !error.includes('net::ERR') &&
      !error.includes('ResizeObserver') &&
      !error.includes('Failed to load milestone video')
    )
    expect(criticalErrors, `Console errors encountered:\n${criticalErrors.join('\n')}`).toEqual([])
  })
})

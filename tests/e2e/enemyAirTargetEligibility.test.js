import { test, expect } from '@playwright/test'

test.describe('Enemy air-target eligibility', () => {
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

  test('[E00023] enemy non-rocket ground units drop airborne Apache/F22 targets while rocket units keep valid air targets', async({ page }) => {
    test.setTimeout(120000)

    await page.goto('/?seed=11')
    await page.waitForSelector('#gameCanvas', { state: 'visible', timeout: 30000 })

    await page.waitForFunction(() => {
      const gs = window.gameState
      return Boolean(gs?.gameStarted && !gs.gamePaused && window.cheatSystem && window.gameInstance?.units)
    }, { timeout: 30000 })

    const setup = await page.evaluate(() => {
      const gs = window.gameState
      const units = window.gameInstance.units
      const humanPlayer = gs.humanPlayer || 'player1'
      const enemyPlayer = humanPlayer === 'player1' ? 'player2' : 'player1'
      const knownUnitIds = new Set(units.map(u => u.id))

      gs.cursorX = 24 * 32
      gs.cursorY = 24 * 32
      window.cheatSystem.processCheatCode(`apache 1 ${humanPlayer}`)
      window.cheatSystem.processCheatCode(`f22Raptor 1 ${humanPlayer}`)
      window.cheatSystem.processCheatCode(`tank_v1 1 ${enemyPlayer}`)
      window.cheatSystem.processCheatCode(`rocketTank 1 ${enemyPlayer}`)

      const spawned = units.filter(u => !knownUnitIds.has(u.id))
      const apache = spawned.find(u => u.type === 'apache' && u.owner === humanPlayer)
      const f22 = spawned.find(u => u.type === 'f22Raptor' && u.owner === humanPlayer)
      const enemyTank = spawned.find(u => u.type === 'tank_v1' && u.owner === enemyPlayer)
      const enemyRocketTank = spawned.find(u => u.type === 'rocketTank' && u.owner === enemyPlayer)
      if (!apache || !f22 || !enemyTank || !enemyRocketTank) {
        return { error: 'Failed to spawn scenario units' }
      }

      apache.flightState = 'airborne'
      apache.altitude = Math.max(apache.maxAltitude || 90, 90)
      apache.targetAltitude = apache.altitude
      apache.manualFlightState = 'hover'
      apache.autoHoldAltitude = true
      apache.helipadLandingRequested = false
      apache.x = 26 * 32
      apache.y = 24 * 32
      apache.tileX = Math.floor(apache.x / 32)
      apache.tileY = Math.floor(apache.y / 32)
      apache.path = []
      apache.moveTarget = null
      apache.flightPlan = {
        x: apache.x + 16,
        y: apache.y + 16,
        stopRadius: 8,
        mode: 'move'
      }

      f22.flightState = 'airborne'
      f22.f22State = 'airborne'
      f22.altitude = Math.max(f22.maxAltitude || 120, 120)
      f22.helipadLandingRequested = false
      f22.x = 26 * 32
      f22.y = 26 * 32
      f22.tileX = Math.floor(f22.x / 32)
      f22.tileY = Math.floor(f22.y / 32)
      f22.path = []
      f22.moveTarget = null
      f22.flightPlan = {
        x: f22.x + 400,
        y: f22.y,
        stopRadius: 8,
        mode: 'move'
      }

      enemyTank.x = 24 * 32
      enemyTank.y = 24 * 32
      enemyTank.tileX = Math.floor(enemyTank.x / 32)
      enemyTank.tileY = Math.floor(enemyTank.y / 32)
      enemyTank.path = []
      enemyTank.moveTarget = null
      enemyTank.target = apache
      enemyTank.targetId = apache.id
      enemyTank.targetType = 'unit'
      enemyTank.lastDecisionTime = 0
      enemyTank.lastTargetChangeTime = 0
      enemyTank.aiAssault = null

      enemyRocketTank.x = 24 * 32
      enemyRocketTank.y = 26 * 32
      enemyRocketTank.tileX = Math.floor(enemyRocketTank.x / 32)
      enemyRocketTank.tileY = Math.floor(enemyRocketTank.y / 32)
      enemyRocketTank.path = []
      enemyRocketTank.moveTarget = null
      enemyRocketTank.target = f22
      enemyRocketTank.targetId = f22.id
      enemyRocketTank.targetType = 'unit'
      enemyRocketTank.lastDecisionTime = 0
      enemyRocketTank.lastTargetChangeTime = 0

      window.__enemyAirTargetE2E = {
        enemyTankId: enemyTank.id,
        enemyRocketTankId: enemyRocketTank.id,
        apacheId: apache.id,
        f22Id: f22.id
      }

      return { ok: true }
    })

    expect(setup.error || null).toBeNull()

    const resultHandle = await page.waitForFunction(() => {
      const tracker = window.__enemyAirTargetE2E
      if (!tracker) return false
      const units = window.gameInstance?.units || []
      const enemyTank = units.find(u => u.id === tracker.enemyTankId)
      const enemyRocketTank = units.find(u => u.id === tracker.enemyRocketTankId)
      const apache = units.find(u => u.id === tracker.apacheId)
      const f22 = units.find(u => u.id === tracker.f22Id)
      if (!enemyTank || !enemyRocketTank || !apache || !f22) return false
      tracker.polls = (tracker.polls || 0) + 1
      for (const aircraft of [apache, f22]) {
        if (aircraft.flightState === 'grounded' || aircraft.altitude < 20) {
          aircraft.flightState = 'airborne'
          aircraft.altitude = aircraft.maxAltitude || 90
          aircraft.helipadLandingRequested = false
          aircraft.gas = aircraft.maxGas || aircraft.gas
        }
      }

      const aimed = enemyTank.target
      const enemyTankDroppedAirTarget = !aimed ||
        (aimed !== apache && aimed.type !== 'apache' && aimed.type !== 'f22Raptor' && aimed.type !== 'f35')
      const rocketTarget = enemyRocketTank.target
      const rocketTankStillTracksAirTarget = Boolean(
        rocketTarget &&
        (rocketTarget.type === 'apache' || rocketTarget.type === 'f22Raptor' || rocketTarget.type === 'f35') &&
        rocketTarget.flightState !== 'grounded'
      )

      if (tracker.polls > 150 && (!enemyTankDroppedAirTarget || !rocketTankStillTracksAirTarget)) {
        return {
          failed: true,
          enemyTankDroppedAirTarget,
          rocketTankStillTracksAirTarget,
          tankTarget: enemyTank.target?.type || enemyTank.targetId || null,
          rocketTarget: rocketTarget?.type || null,
          rocketFlight: rocketTarget?.flightState || null,
          apacheFlightState: apache.flightState,
          f22FlightState: f22.flightState
        }
      }
      if (!enemyTankDroppedAirTarget) return false
      if (!rocketTankStillTracksAirTarget) return false

      return {
        failed: false,
        enemyTankDroppedAirTarget,
        rocketTankStillTracksAirTarget,
        enemyTankTargetId: enemyTank.targetId || null,
        enemyRocketTankTargetId: enemyRocketTank.targetId || null,
        apacheFlightState: apache.flightState,
        f22FlightState: f22.flightState
      }
    }, { timeout: 20000 })

    const result = await resultHandle.jsonValue()
    expect(result.failed, JSON.stringify(result)).toBe(false)

    expect(result.enemyTankDroppedAirTarget).toBe(true)
    expect(result.rocketTankStillTracksAirTarget).toBe(true)
    expect(result.apacheFlightState).toBe('airborne')
    expect(result.f22FlightState).toBe('airborne')

    const criticalErrors = consoleErrors.filter(error =>
      !error.includes('favicon') &&
      !error.includes('404') &&
      !error.includes('net::ERR') &&
      !error.includes('ResizeObserver') &&
      !error.includes('Failed to load milestone video')
    )
    expect(criticalErrors, `Console errors encountered:\n${criticalErrors.join('\n')}`).toEqual([])
  })

  test('[E00024] enemy base-defense target selection ignores airborne-only threats for non-AA units', async({ page }) => {
    test.setTimeout(120000)

    await page.goto('/?seed=11')
    await page.waitForSelector('#gameCanvas', { state: 'visible', timeout: 30000 })

    await page.waitForFunction(() => {
      const gs = window.gameState
      return Boolean(gs?.gameStarted && !gs.gamePaused && window.cheatSystem && window.gameInstance?.units)
    }, { timeout: 30000 })

    const setup = await page.evaluate(() => {
      const gs = window.gameState
      const units = window.gameInstance.units
      const buildings = gs.buildings || []
      const humanPlayer = gs.humanPlayer || 'player1'
      const enemyPlayer = humanPlayer === 'player1' ? 'player2' : 'player1'
      const enemyBaseBuilding = buildings.find(b => b.owner === enemyPlayer && b.health > 0)
      if (!enemyBaseBuilding) {
        return { error: 'Missing enemy building for base-defense scenario' }
      }

      const knownUnitIds = new Set(units.map(u => u.id))
      gs.cursorX = (enemyBaseBuilding.x + 6) * 32
      gs.cursorY = (enemyBaseBuilding.y + 3) * 32
      window.cheatSystem.processCheatCode(`tank_v1 1 ${enemyPlayer}`)
      window.cheatSystem.processCheatCode(`apache 1 ${humanPlayer}`)
      window.cheatSystem.processCheatCode(`tank_v1 1 ${humanPlayer}`)

      const spawned = units.filter(u => !knownUnitIds.has(u.id))
      const enemyTank = spawned.find(u => u.type === 'tank_v1' && u.owner === enemyPlayer)
      const playerApache = spawned.find(u => u.type === 'apache' && u.owner === humanPlayer)
      const playerTank = spawned.find(u => u.type === 'tank_v1' && u.owner === humanPlayer)
      if (!enemyTank || !playerApache || !playerTank) {
        return { error: 'Failed to spawn units for base-defense test' }
      }

      const buildingCenterX = (enemyBaseBuilding.x + (enemyBaseBuilding.width || 1) / 2) * 32
      const buildingCenterY = (enemyBaseBuilding.y + (enemyBaseBuilding.height || 1) / 2) * 32

      enemyTank.x = buildingCenterX + 32
      enemyTank.y = buildingCenterY + 32
      enemyTank.tileX = Math.floor(enemyTank.x / 32)
      enemyTank.tileY = Math.floor(enemyTank.y / 32)
      enemyTank.path = []
      enemyTank.moveTarget = null
      enemyTank.target = null
      enemyTank.targetId = null
      enemyTank.lastDecisionTime = 0
      enemyTank.lastTargetChangeTime = 0
      enemyTank.defendingBase = false

      // Place airborne Apache very close to enemy base (invalid target for non-AA tank)
      playerApache.flightState = 'airborne'
      playerApache.altitude = Math.max(playerApache.maxAltitude || 90, 90)
      playerApache.x = buildingCenterX + 2 * 32
      playerApache.y = buildingCenterY
      playerApache.tileX = Math.floor(playerApache.x / 32)
      playerApache.tileY = Math.floor(playerApache.y / 32)
      playerApache.path = []
      playerApache.moveTarget = null

      // Place ground tank slightly farther; this must become defense target
      playerTank.x = buildingCenterX + 4 * 32
      playerTank.y = buildingCenterY
      playerTank.tileX = Math.floor(playerTank.x / 32)
      playerTank.tileY = Math.floor(playerTank.y / 32)
      playerTank.path = []
      playerTank.moveTarget = null

      window.__enemyBaseDefenseAirTargetE2E = {
        enemyTankId: enemyTank.id,
        playerApacheId: playerApache.id,
        playerTankId: playerTank.id
      }

      return { ok: true }
    })

    expect(setup.error || null).toBeNull()

    const resultHandle = await page.waitForFunction(() => {
      const tracker = window.__enemyBaseDefenseAirTargetE2E
      if (!tracker) return false
      const units = window.gameInstance?.units || []
      const enemyTank = units.find(u => u.id === tracker.enemyTankId)
      const playerApache = units.find(u => u.id === tracker.playerApacheId)
      const playerTank = units.find(u => u.id === tracker.playerTankId)
      if (!enemyTank || !playerApache || !playerTank) return false

      const notTrackingAirborneApache = enemyTank.targetId !== playerApache.id && enemyTank.target !== playerApache
      const selectedGroundThreat = enemyTank.targetId === playerTank.id || enemyTank.target === playerTank
      if (!notTrackingAirborneApache || !selectedGroundThreat) return false

      return {
        enemyTankTargetId: enemyTank.targetId || enemyTank.target?.id || null,
        selectedGroundThreat,
        notTrackingAirborneApache,
        apacheFlightState: playerApache.flightState
      }
    }, { timeout: 30000 })

    const result = await resultHandle.jsonValue()
    expect(result.apacheFlightState).toBe('airborne')
    expect(result.notTrackingAirborneApache).toBe(true)
    expect(result.selectedGroundThreat).toBe(true)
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

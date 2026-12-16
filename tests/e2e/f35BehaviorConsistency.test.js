import { test, expect } from '@playwright/test'
import { mirrorLiveBullets } from './helpers/liveBullets.js'

test.describe('F35 behavior consistency', () => {
  test('[E00044] enforces airborne-only bombing, no move autoland, slot reservation, and bomb no-trail', { tag: ['@slow'] }, async({ page }) => {
    test.setTimeout(180000)

    await mirrorLiveBullets(page)
    await page.addInitScript(() => {
      localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })

    await page.goto('/?seed=21')
    await page.waitForSelector('#gameCanvas', { state: 'visible', timeout: 30000 })
    await page.waitForFunction(() => Boolean(window.gameState?.gameStarted && window.cheatSystem && window.gameInstance?.units), { timeout: 30000 })

    const setup = await page.evaluate(() => {
      const gs = window.gameState
      const units = window.gameInstance.units
      const buildings = gs.buildings
      const humanPlayer = gs.humanPlayer || 'player1'
      const knownUnitIds = new Set(units.map(u => u.id))
      const knownBuildingIds = new Set(buildings.map(b => b.id))

      gs.cursorX = 18 * 32
      gs.cursorY = 18 * 32
      window.cheatSystem.processCheatCode(`build airstrip ${humanPlayer}`)
      const airstrip = buildings.find(b => b.type === 'airstrip' && b.owner === humanPlayer && !knownBuildingIds.has(b.id))
      if (!airstrip) return { error: 'missing airstrip' }

      gs.cursorX = 32 * 32
      gs.cursorY = 16 * 32
      window.cheatSystem.processCheatCode('build powerPlant player2')
      const target = buildings.find(b => b.type === 'powerPlant' && !knownBuildingIds.has(b.id))
      if (!target) return { error: 'missing target' }
      target.health = 200

      gs.cursorX = (airstrip.x + 1) * 32
      gs.cursorY = (airstrip.y + 1) * 32
      window.cheatSystem.processCheatCode(`f35 3 ${humanPlayer}`)
      const f35s = units.filter(u => u.type === 'f35' && u.owner === humanPlayer && !knownUnitIds.has(u.id))
      if (f35s.length < 3) return { error: 'missing f35s' }

      const [grounded, moveJet, attackJet] = f35s
      // An assigned target launches the jet. Bombs stay locked until it is airborne.
      grounded.flightState = 'grounded'
      grounded.altitude = 0
      grounded.manualFlightState = 'auto'
      grounded.target = target
      grounded.rocketAmmo = 1
      grounded.canFire = true
      grounded.commandIntent = 'attack'

      // At 80% altitude the movement update correctly reports takeoff.
      // Start this already-airborne fixture at its cruising height.
      moveJet.flightState = 'airborne'
      moveJet.altitude = moveJet.maxAltitude
      moveJet.commandIntent = 'move'
      moveJet.helipadLandingRequested = false
      moveJet.groundLandingRequested = false
      moveJet.flightPlan = {
        x: (35 * 32) + 16,
        y: (22 * 32) + 16,
        stopRadius: 10,
        mode: 'manual',
        destinationTile: { x: 35, y: 22 }
      }

      const targetCenterX = target.x * 32 + (target.width * 32) / 2
      const targetCenterY = target.y * 32 + (target.height * 32) / 2
      attackJet.x = targetCenterX - 16
      attackJet.y = targetCenterY - 16
      attackJet.tileX = Math.floor((attackJet.x + 16) / 32)
      attackJet.tileY = Math.floor((attackJet.y + 16) / 32)
      attackJet.flightState = 'airborne'
      attackJet.altitude = Math.max(56, (attackJet.maxAltitude || 64) * 0.9)
      attackJet.manualFlightState = 'auto'
      attackJet.commandIntent = 'attack'
      attackJet.target = target
      attackJet.rocketAmmo = 1
      attackJet.canFire = true
      attackJet.helipadLandingRequested = false
      attackJet.groundLandingRequested = false

      return {
        groundedId: grounded.id,
        moveId: moveJet.id,
        attackId: attackJet.id,
        targetId: target.id,
        airstripId: airstrip.id
      }
    })

    expect(setup.error || '').toBe('')

    const bombState = await page.waitForFunction(({ attackId }) => {
      const bullets = window.gameInstance?.gameLoop?.bullets || []
      const f35Bombs = bullets.filter(bullet => bullet && bullet.originType === 'f35Bomb')
      const attackBomb = f35Bombs.find(bullet => bullet.shooter?.id === attackId)
      if (!attackBomb) return false
      const groundedBomb = f35Bombs.some(bullet => {
        const shooter = bullet.shooter
        return shooter && (shooter.flightState === 'grounded' || (shooter.altitude || 0) <= 2)
      })
      return {
        hasBomb: true,
        groundedBomb,
        bombNoTrail: f35Bombs.every(bullet => bullet.noTrail === true && (!Array.isArray(bullet.trail) || bullet.trail.length <= 1))
      }
    }, setup, { timeout: 15000 })

    const mid = await page.evaluate(({ groundedId, moveId }) => {
      const units = window.gameInstance.units
      const grounded = units.find(unit => unit.id === groundedId)
      const moveJet = units.find(unit => unit.id === moveId)
      return {
        groundedAmmo: grounded?.rocketAmmo,
        groundedState: grounded?.flightState,
        moveState: moveJet?.flightState,
        moveManual: moveJet?.manualFlightState,
        moveIntent: moveJet?.commandIntent
      }
    }, setup)
    const bombs = await bombState.jsonValue()

    expect(bombs.groundedBomb).toBe(false)
    expect(mid.groundedState === 'grounded' || mid.groundedState === 'airborne' || mid.groundedState === 'takeoff').toBe(true)
    if (mid.groundedState === 'grounded') expect(mid.groundedAmmo).toBe(1)
    expect(mid.moveState).toBe('airborne')
    expect(mid.moveManual).not.toBe('land')
    expect(mid.moveIntent).toBe('move')
    expect(bombs.hasBomb).toBeTruthy()
    expect(bombs.bombNoTrail).toBeTruthy()

    await page.evaluate(({ moveId, attackId, airstripId }) => {
      const units = window.gameInstance.units
      const buildings = window.gameState.buildings || []
      const moveJet = units.find(u => u.id === moveId)
      const attackJet = units.find(u => u.id === attackId)
      const strip = buildings.find(b => b.id === airstripId)

      const releaseLanding = jet => {
        if (!jet) return
        jet.target = null
        jet.rocketAmmo = 0
        jet.commandIntent = 'returnToBase'
        jet.helipadLandingRequested = false
        jet.helipadTargetId = null
        jet.airstripParkingSlotIndex = null
        jet.flightPlan = null
        jet.homeAirstripId = strip?.id || jet.homeAirstripId
      }
      releaseLanding(moveJet)
      releaseLanding(attackJet)
      if (strip && Array.isArray(strip.f22ReservedSlotUnitIds)) {
        strip.f22ReservedSlotUnitIds.fill(null)
      }
    }, setup)

    await page.waitForFunction(({ moveId, attackId }) => {
      const units = window.gameInstance.units
      const moveJet = units.find(unit => unit.id === moveId)
      const attackJet = units.find(unit => unit.id === attackId)
      return Number.isInteger(moveJet?.airstripParkingSlotIndex) &&
        Number.isInteger(attackJet?.airstripParkingSlotIndex)
    }, setup, { timeout: 15000 })

    const slots = await page.evaluate(({ moveId, attackId, airstripId }) => {
      const units = window.gameInstance.units
      const buildings = window.gameState.buildings || []
      const moveJet = units.find(u => u.id === moveId)
      const attackJet = units.find(u => u.id === attackId)
      const strip = buildings.find(b => b.id === airstripId)
      return {
        slotA: moveJet?.airstripParkingSlotIndex,
        slotB: attackJet?.airstripParkingSlotIndex,
        reservedA: strip?.f22ReservedSlotUnitIds?.[moveJet?.airstripParkingSlotIndex],
        reservedB: strip?.f22ReservedSlotUnitIds?.[attackJet?.airstripParkingSlotIndex]
      }
    }, setup)

    expect(Number.isInteger(slots.slotA)).toBeTruthy()
    expect(Number.isInteger(slots.slotB)).toBeTruthy()
    expect(slots.slotA).not.toBe(slots.slotB)
    expect(slots.reservedA).toBeTruthy()
    expect(slots.reservedB).toBeTruthy()
  })
})

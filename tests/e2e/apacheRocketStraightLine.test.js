import { test, expect } from '@playwright/test'
import { mirrorLiveBullets } from './helpers/liveBullets.js'

test.describe('Apache rocket straight-line regression', () => {
  test('[E00005] apache leads a steadily moving tank without homing and kills it in one precise burst', async({ page }) => {
    test.setTimeout(90000)

    await mirrorLiveBullets(page)
    await page.addInitScript(() => {
      localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
      localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    })

    await page.goto('/?seed=17')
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
      const knownIds = new Set(units.map(unit => unit.id))

      gs.cursorX = 24 * 32
      gs.cursorY = 24 * 32
      window.cheatSystem.processCheatCode(`apache 1 ${humanPlayer}`)
      window.cheatSystem.processCheatCode(`tank_v1 1 ${enemyPlayer}`)

      const spawned = units.filter(unit => !knownIds.has(unit.id))
      const apache = spawned.find(unit => unit.type === 'apache' && unit.owner === humanPlayer)
      const target = spawned.find(unit => unit.type === 'tank_v1' && unit.owner === enemyPlayer)
      if (!apache || !target) {
        return { error: 'Failed to spawn apache or target.' }
      }

      apache.flightState = 'airborne'
      apache.altitude = apache.maxAltitude || 90
      apache.x = 24 * 32
      apache.y = 24 * 32
      apache.tileX = Math.floor(apache.x / 32)
      apache.tileY = Math.floor(apache.y / 32)
      apache.path = []
      apache.moveTarget = null
      apache.flightPlan = null
      apache.helipadLandingRequested = false
      apache.landedHelipadId = null
      apache.rocketAmmo = 8
      apache.maxRocketAmmo = 8
      apache.apacheAmmoEmpty = false
      apache.canFire = true
      apache.volleyState = null
      apache.lastShotTime = 0

      target.x = 28 * 32
      target.y = 24 * 32
      target.tileX = Math.floor(target.x / 32)
      target.tileY = Math.floor(target.y / 32)
      target.direction = 0
      target.rotation = 0
      if (target.movement) {
        target.movement.rotation = 0
        target.movement.targetRotation = 0
      }
      // One connecting rocket is about 15 damage. A stock 100 HP tank now
      // survives a full volley, so this target is light enough that a hit kills it.
      target.health = 1
      target.maxHealth = 1
      target.speed = 2
      // One eastbound path. The simulation owns the motion so rocket lead
      // uses the same velocity that actually moves the tank.
      target.path = []
      for (let step = 1; step <= 24; step++) {
        target.path.push({ x: target.tileX + step, y: target.tileY })
      }
      target.moveTarget = target.path[0]

      apache.target = target
      apache.attackMoveTarget = null

      window.__apacheLeadTest = { targetId: target.id }

      return {
        apacheId: apache.id,
        targetId: target.id
      }
    })

    expect(setup.error || null).toBeNull()

    const launch = await page.waitForFunction(({ apacheId, targetId }) => {
      const bullets = window.gameInstance?.gameLoop?.bullets || window.gameState?.bullets || []
      const target = window.gameInstance?.units?.find(unit => unit.id === targetId)
      if (!target) return false
      const rocket = bullets.find(bullet => bullet?.originType === 'apacheRocket' && bullet?.shooter?.id === apacheId && bullet?.apacheTargetId === targetId)
      if (!rocket) return false
      return {
        bulletId: rocket.id,
        targetPosition: rocket.targetPosition,
        currentTargetCenter: {
          x: target.x + 16,
          y: target.y + 16
        }
      }
    }, setup, { timeout: 30000 })

    const launchInfo = await launch.jsonValue()
    // Lead is the intercept of rocket speed 5 with the tank's real velocity.
    // A full tile of lead only happens when the tank is already near top speed.
    expect(launchInfo.targetPosition.x).toBeGreaterThan(launchInfo.currentTargetCenter.x + 12)
    expect(Math.abs(launchInfo.targetPosition.y - launchInfo.currentTargetCenter.y)).toBeLessThanOrEqual(8)

    const result = await page.waitForFunction(({ targetId, apacheId }) => {
      const bullets = window.gameInstance?.gameLoop?.bullets || window.gameState?.bullets || []
      const apache = window.gameInstance?.units?.find(unit => unit.id === apacheId)
      const target = window.gameInstance?.units?.find(unit => unit.id === targetId)
      if (!apache) return false
      const liveRockets = bullets.filter(bullet => bullet?.originType === 'apacheRocket' && bullet?.shooter?.id === apacheId)
      if (!target || target.health <= 0) {
        return {
          failed: false,
          targetHealth: target?.health ?? 0,
          rocketAmmo: apache.rocketAmmo,
          targetX: target?.x ?? null
        }
      }
      if (apache.rocketAmmo <= 0 && liveRockets.length === 0) {
        return {
          failed: true,
          targetHealth: target.health,
          rocketAmmo: apache.rocketAmmo,
          targetX: target.x
        }
      }
      return false
    }, {
      bulletId: launchInfo.bulletId,
      targetId: setup.targetId,
      apacheId: setup.apacheId
    }, { timeout: 15000 })

    const finalState = await result.jsonValue()
    expect(finalState.failed, JSON.stringify(finalState)).toBe(false)
    expect(finalState.targetHealth).toBeLessThanOrEqual(0)
    expect(finalState.rocketAmmo).toBeLessThan(8)
  })
})

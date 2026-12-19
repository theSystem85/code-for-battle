import { test, expect } from '@playwright/test'
import { requestedSpeedParity, beginSpeedParity, attachSpeedParity } from './helpers/speedParity.js'
import { prepareRegressionScenario, observeSimulation, pollRegressionState } from './helpers/regressionScenario.js'

test('[E00098] rocket tank hits an airborne Apache and fires no rockets after an ordinary move order', { tag: ['@smoke'] }, async({ page }) => {
  await prepareRegressionScenario(page, 212, 64)
  await page.evaluate(() => {
    const r = window.__regression
    r.rocket = r.unit('rocketTank', r.human, 22, 24)
    r.apache = r.unit('apache', r.enemy, 27, 24)
    r.apache.flightState = 'airborne'
    r.apache.altitude = r.apache.maxAltitude
    r.apache.manualFlightState = 'hover'
    r.apache.autoHoldAltitude = true
    r.apache.llmOrderLockUntil = Number.MAX_SAFE_INTEGER
    r.apache.rocketAmmo = r.apache.maxRocketAmmo // Empty ammunition would trigger automatic resupply.
    r.apache.target = null
    r.apache.dodgeChance = 0
    r.apache.health = r.apache.maxHealth = 10000
    r.rocket.target = r.apache
    r.rocket.ammunition = r.rocket.maxAmmunition
    r.rocket.allowedToAttack = true
    window.gameState.gamePaused = false
  })
  await pollRegressionState(page, 'Rocket tank must fire and damage a target that remains airborne', () => {
    const r = window.__regression
    return { damaged: r.apache.health < 10000, airborne: r.apache.flightState !== 'grounded',
      health: r.apache.health, altitude: r.apache.altitude, ammo: r.rocket.ammunition,
      target: r.rocket.target?.id, heading: r.rocket.direction, turret: r.rocket.turretDirection,
      burstActive: Boolean(r.rocket.burstState), apacheTarget: r.apache.target?.id }
  }, { damaged: true, airborne: true })
  await page.evaluate(() => {
    const r = window.__regression
    window.unitCommandsHandler.handleMovementCommand([r.rocket], 22 * 32, 30 * 32, window.gameState.mapGrid)
    r.moveAmmo = r.rocket.ammunition
    r.moveShotTime = r.rocket.lastShotTime
    r.startY = r.rocket.y
  })
  // Longer than the 12-second rocket cooldown; also covers cancellation of an active burst.
  await observeSimulation(page, 14000)
  const state = await page.evaluate(() => {
    const r = window.__regression
    return { target: r.rocket.target?.id || null, ammo: r.rocket.ammunition,
      initialAmmo: r.moveAmmo, lastShot: r.rocket.lastShotTime ?? null,
      initialShot: r.moveShotTime ?? null, moved: r.rocket.y > r.startY, burstActive: Boolean(r.rocket.burstState) }
  })
  expect(state, `After ordinary move: ${JSON.stringify(state)}`).toMatchObject({
    target: null, ammo: state.initialAmmo, lastShot: state.initialShot, moved: true, burstActive: false
  })
})

async function startRocketRangeScenario(page, elevated, speedMode) {
  await prepareRegressionScenario(page, 212, 64)
  await page.evaluate(({ elevated, auditEnabled }) => {
    const r = window.__regression
    const gs = window.gameState
    // A tile converted to land can still inherit a cliff tier from the seed.
    // Deliberately put the firing lane one tier above the target in the
    // elevated case, rather than inheriting random terrain.
    for (let y = 16; y <= 40; y++) {
      for (let x = 16; x <= 40; x++) gs.mapGrid[y][x].cliffLevel = elevated && x <= 31 ? 1 : 0
    }
    r.rocket = r.unit('rocketTank', r.human, 17, 24)
    r.target = r.building('powerPlant', r.enemy, 38, 24)
    r.initialX = r.rocket.x
    r.initialAmmo = r.rocket.ammunition
    window.unitCommandsHandler.handleAttackCommand([r.rocket], r.target, gs.mapGrid)
    if (auditEnabled) {
      window.__cfbSpeedCaseRead = () => {
        const { rocket, target, initialX, initialAmmo } = r
        const moved = rocket.x > initialX
        const fired = rocket.ammunition < initialAmmo
        const stopped = !rocket.moveTarget && !rocket.path.length && !rocket.movement.isMoving
        return {
          terminal: Boolean(moved && fired && stopped),
          state: {
            terrain: elevated ? 'one-tier-lane' : 'flat',
            owner: rocket.owner,
            x: rocket.x, y: rocket.y, health: rocket.health, ammo: rocket.ammunition,
            moved, fired, stopped: Boolean(stopped), targetOwner: target.owner, targetType: target.type,
            targetX: target.x, targetY: target.y, targetHealth: target.health,
            playerMoney: gs.money
          }
        }
      }
    }
    if (!auditEnabled) gs.gamePaused = false
  }, { elevated, auditEnabled: Boolean(speedMode) })
  if (speedMode) {
    await beginSpeedParity(page, speedMode)
    await page.evaluate(() => { window.gameState.gamePaused = false })
  }
}

async function observeStoppedRocketShot(page, minDistance, maxDistance, elevationDifference) {
  await pollRegressionState(page, 'The rocket tank must drive into range, stop and fire', () => {
    const { rocket, target, initialX, initialAmmo } = window.__regression
    const { mapGrid } = window.gameState
    const targetX = target.x + target.width / 2
    const targetY = target.y + target.height / 2
    const rocketX = rocket.x / 32 + 0.5
    const rocketY = rocket.y / 32 + 0.5
    return {
      moved: rocket.x > initialX,
      fired: rocket.ammunition < initialAmmo,
      stopped: !rocket.moveTarget && !rocket.path.length && !rocket.movement.isMoving,
      distance: Math.hypot(targetX - rocketX, targetY - rocketY),
      elevationDifference: mapGrid[Math.floor(rocketY)][Math.floor(rocketX)].cliffLevel -
        mapGrid[Math.floor(targetY)][Math.floor(targetX)].cliffLevel
    }
  }, { moved: true, fired: true, stopped: true, elevationDifference }, 30000)

  const distance = await page.evaluate(() => {
    const { rocket, target } = window.__regression
    return Math.hypot(target.x + target.width / 2 - (rocket.x / 32 + 0.5),
      target.y + target.height / 2 - (rocket.y / 32 + 0.5))
  })
  expect(distance).toBeGreaterThan(minDistance)
  expect(distance).toBeLessThanOrEqual(maxDistance)
}

test('[E00280] an ordered rocket tank approaches an enemy building and fires from its extended range', async({ page }, testInfo) => {
  const mode = requestedSpeedParity(testInfo, 'E00280')
  await startRocketRangeScenario(page, false, mode)
  await observeStoppedRocketShot(page, 13.5, 16.2, 0)
  await attachSpeedParity(page, testInfo, 'E00280', mode)
})

test('[E00320] a one-tier elevated rocket tank stops and fires beyond flat-ground range', async({ page }, testInfo) => {
  const mode = requestedSpeedParity(testInfo, 'E00320')
  await startRocketRangeScenario(page, true, mode)
  await observeStoppedRocketShot(page, 16.2, 17.2, 1)
  await attachSpeedParity(page, testInfo, 'E00320', mode)
})

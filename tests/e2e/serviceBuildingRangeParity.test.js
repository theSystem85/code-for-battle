import { test, expect } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'
import { attachSpeedParity, beginSpeedParity, requestedSpeedParity } from './helpers/speedParity.js'

test.describe('Service building range parity', () => {
  /** @type {string[]} */
  let consoleErrors = []

  test.beforeEach(async({ page }) => {
    consoleErrors = []

    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(`${msg.text()} (${msg.location().url})`)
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

  // TEST-3d5f99690abc473d94569a0a3b7c31ed
  test('[E00105] gas stations and ammunition factories service tanks at hospital-range distance', { tag: ['@slow'] }, async({ page }, testInfo) => {
    const mode = requestedSpeedParity(testInfo, 'E00105')
    test.setTimeout(120000)

    // The local game server does not provide multiplayer presence.
    await page.route('**/api/presence', route => route.fulfill({ json: { playing: 0, onlineMultiplayer: 0 } }))
    await prepareRegressionScenario(page, 21, 64)

    const scenario = await page.evaluate(auditEnabled => {
      const gs = window.gameState
      const { human, building, unit } = window.__regression
      const gasStation = building('gasStation', human, 20, 20)
      const ammunitionFactory = building('ammunitionFactory', human, 30, 20)
      const gasTank = unit('tank_v1', human, 26, 21)
      const ammoTank = unit('tank_v1', human, 35, 21)

      gasTank.gas = 0
      gasTank.refueling = false
      gasTank.gasRefillTimer = 0

      ammoTank.ammunition = 0
      ammoTank.resupplyingAmmo = false
      ammoTank.ammoRefillTimer = 0

      const gasDistanceTiles = Math.hypot((gasTank.tileX + 0.5) - (gasStation.x + gasStation.width / 2), (gasTank.tileY + 0.5) - (gasStation.y + gasStation.height / 2))
      const ammoDistanceTiles = Math.hypot((ammoTank.tileX + 0.5) - (ammunitionFactory.x + ammunitionFactory.width / 2), (ammoTank.tileY + 0.5) - (ammunitionFactory.y + ammunitionFactory.height / 2))

      if (auditEnabled) {
        window.__cfbSpeedCaseRead = () => ({
          terminal: gasTank.gas > 0 && gasTank.refueling && ammoTank.ammunition > 0 && ammoTank.resupplyingAmmo,
          state: {
            money: gs.money,
            stations: [gasStation, ammunitionFactory].map(({ owner, type, x, y, health }) => ({ owner, type, x, y, health })),
            units: [gasTank, ammoTank].map(u => ({ owner: u.owner, type: u.type, x: u.x, y: u.y,
              health: u.health, gas: u.gas, maxGas: u.maxGas, ammunition: u.ammunition, maxAmmunition: u.maxAmmunition,
              refueling: u.refueling, resupplyingAmmo: u.resupplyingAmmo,
              gasRefillTimer: u.gasRefillTimer, ammoRefillTimer: u.ammoRefillTimer }))
          }
        })
      } else {
        gs.gamePaused = false
      }
      return {
        gasStationId: gasStation.id,
        ammunitionFactoryId: ammunitionFactory.id,
        gasTankId: gasTank.id,
        ammoTankId: ammoTank.id,
        gasDistanceTiles,
        ammoDistanceTiles
      }
    }, Boolean(mode))
    if (mode) {
      await beginSpeedParity(page, mode)
      await page.evaluate(() => { window.gameState.gamePaused = false })
    }

    expect(scenario.error || '').toBe('')
    expect(scenario.gasDistanceTiles).toBeGreaterThan(2.828)
    expect(scenario.gasDistanceTiles).toBeLessThan(5.657)
    expect(scenario.ammoDistanceTiles).toBeGreaterThan(2.828)
    expect(scenario.ammoDistanceTiles).toBeLessThan(5.657)

    await page.waitForFunction(({ gasTankId, ammoTankId }) => {
      const units = window.gameInstance?.units || []
      const gasTank = units.find(unit => unit.id === gasTankId)
      const ammoTank = units.find(unit => unit.id === ammoTankId)
      return Boolean(
        gasTank && gasTank.gas > 0 && gasTank.refueling &&
        ammoTank && ammoTank.ammunition > 0 && ammoTank.resupplyingAmmo
      )
    }, scenario, { timeout: 20000 })

    const finalState = await page.evaluate(({ gasTankId, ammoTankId }) => {
      const units = window.gameInstance?.units || []
      const gasTank = units.find(unit => unit.id === gasTankId)
      const ammoTank = units.find(unit => unit.id === ammoTankId)
      return {
        gas: gasTank?.gas,
        maxGas: gasTank?.maxGas,
        refueling: gasTank?.refueling,
        ammunition: ammoTank?.ammunition,
        maxAmmunition: ammoTank?.maxAmmunition,
        resupplyingAmmo: ammoTank?.resupplyingAmmo
      }
    }, scenario)

    expect(finalState.gas).toBeGreaterThan(0)
    expect(finalState.gas).toBeLessThanOrEqual(finalState.maxGas)
    expect(finalState.refueling).toBe(true)
    expect(finalState.ammunition).toBeGreaterThan(0)
    expect(finalState.ammunition).toBeLessThanOrEqual(finalState.maxAmmunition)
    expect(finalState.resupplyingAmmo).toBe(true)
    expect(consoleErrors).toEqual([])
    await attachSpeedParity(page, testInfo, 'E00105', mode)
  })
})

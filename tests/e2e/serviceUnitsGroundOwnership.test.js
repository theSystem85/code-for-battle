import { test, expect } from '@playwright/test'
import { observeSimulation, prepareRegressionScenario } from './helpers/regressionScenario.js'

test.describe('Service units only affect friendly grounded units', () => {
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
  })

  // TEST-d86f5c5432c84941ad2206b906667078
  test('[E00106] support vehicles service friendly grounded units and exclude airborne aircraft and enemy units', { tag: ['@slow'] }, async({ page }) => {
    test.setTimeout(120000)

    await page.route('**/api/presence', route => route.fulfill({ json: { playing: 0, onlineMultiplayer: 0 } }))
    await prepareRegressionScenario(page, 17, 64)

    const scenario = await page.evaluate(async() => {
      const { human, enemy } = window.__regression
      const { createUnit, updateUnitOccupancy, removeUnitOccupancy } = await import('/src/units.js')
      const { units } = window.gameInstance
      const { occupancyMap } = window.gameState
      const unit = (type, owner, x, y) => {
        const created = createUnit({ id: owner }, type, x, y)
        created.alertMode = false
        units.push(created)
        updateUnitOccupancy(created, -1, -1, occupancyMap)
        return created
      }
      const enemyAmmoTruck = unit('ammunitionTruck', enemy, 23, 24)
      const apache = unit('apache', enemy, 24, 24)
      const enemyAmmoTarget = unit('tank_v1', human, 23, 25)
      unit('ammunitionTruck', human, 27, 24)
      const friendlyAmmoTarget = unit('tank_v1', human, 28, 24)
      const enemyTanker = unit('tankerTruck', enemy, 31, 24)
      const enemyAmbulance = unit('ambulance', enemy, 32, 23)
      unit('recoveryTank', enemy, 32, 25)
      const serviceEnemyTarget = unit('tank_v1', human, 32, 24)
      const friendlyTanker = unit('tankerTruck', human, 35, 24)
      const friendlyAmbulance = unit('ambulance', human, 36, 23)
      unit('recoveryTank', human, 36, 25)
      const serviceFriendlyTarget = unit('tank_v1', human, 36, 24)

      removeUnitOccupancy(apache, occupancyMap, { ignoreFlightState: true })
      apache.isAirUnit = true
      apache.flightState = 'airborne'
      apache.altitude = apache.maxAltitude
      apache.manualFlightState = 'hover'
      apache.autoHoldAltitude = true
      apache.occupancyRemoved = true
      apache.groundedOccupancyApplied = false
      apache.rocketAmmo = 0
      apache.maxRocketAmmo = Math.max(apache.maxRocketAmmo || 12, 12)
      apache.path = []
      apache.moveTarget = null

      enemyAmmoTarget.ammunition = 10
      enemyAmmoTarget.maxAmmunition = enemyAmmoTarget.maxAmmunition || 40
      friendlyAmmoTarget.ammunition = 10
      friendlyAmmoTarget.maxAmmunition = friendlyAmmoTarget.maxAmmunition || 40

      serviceEnemyTarget.gas = 100
      serviceEnemyTarget.maxGas = serviceEnemyTarget.maxGas || 1000
      serviceEnemyTarget.crew = { driver: false, commander: true, gunner: true, loader: true }
      serviceEnemyTarget.health = 40
      serviceEnemyTarget.maxHealth = 100

      serviceFriendlyTarget.gas = 100
      serviceFriendlyTarget.maxGas = serviceFriendlyTarget.maxGas || 1000
      serviceFriendlyTarget.crew = { driver: false, commander: true, gunner: true, loader: true }
      serviceFriendlyTarget.health = 40
      serviceFriendlyTarget.maxHealth = 100

      enemyTanker.supplyGas = enemyTanker.maxSupplyGas || 10000
      enemyAmbulance.medics = 5

      friendlyTanker.supplyGas = friendlyTanker.maxSupplyGas || 10000
      friendlyAmbulance.medics = 5

      window.gameState.gamePaused = false
      return {
        apacheId: apache.id,
        enemyAmmoTruckId: enemyAmmoTruck.id,
        enemyAmmoCargo: enemyAmmoTruck.ammoCargo,
        enemyAmmoTargetId: enemyAmmoTarget.id,
        friendlyAmmoTargetId: friendlyAmmoTarget.id,
        serviceEnemyTargetId: serviceEnemyTarget.id,
        serviceFriendlyTargetId: serviceFriendlyTarget.id
      }
    })

    await observeSimulation(page, 4000)

    const result = await page.evaluate(ids => {
      const units = window.gameInstance?.units || []
      const getUnit = id => units.find(unit => unit.id === id)
      const apache = getUnit(ids.apacheId)
      const enemyAmmoTarget = getUnit(ids.enemyAmmoTargetId)
      const friendlyAmmoTarget = getUnit(ids.friendlyAmmoTargetId)
      const serviceEnemyTarget = getUnit(ids.serviceEnemyTargetId)
      const serviceFriendlyTarget = getUnit(ids.serviceFriendlyTargetId)

      return {
        apacheRocketAmmo: apache?.rocketAmmo,
        apacheFlightState: apache?.flightState,
        enemyAmmoCargo: getUnit(ids.enemyAmmoTruckId)?.ammoCargo,
        enemyAmmo: enemyAmmoTarget?.ammunition,
        friendlyAmmo: friendlyAmmoTarget?.ammunition,
        enemyGas: serviceEnemyTarget?.gas,
        friendlyGas: serviceFriendlyTarget?.gas,
        enemyCrewDriver: serviceEnemyTarget?.crew?.driver,
        friendlyCrewDriver: serviceFriendlyTarget?.crew?.driver,
        enemyHealth: serviceEnemyTarget?.health,
        friendlyHealth: serviceFriendlyTarget?.health
      }
    }, scenario)

    expect(result.apacheFlightState).toBe('airborne')
    expect(result.apacheRocketAmmo).toBe(0)
    expect(result.enemyAmmoCargo).toBe(scenario.enemyAmmoCargo)
    expect(result.enemyAmmo).toBe(10)
    expect(result.friendlyAmmo).toBeGreaterThan(10)
    expect(result.enemyGas).toBe(100)
    expect(result.friendlyGas).toBeGreaterThan(100)
    expect(result.enemyCrewDriver).toBe(false)
    expect(result.friendlyCrewDriver).toBe(true)
    expect(result.enemyHealth).toBe(40)
    expect(result.friendlyHealth).toBeGreaterThan(40)
    expect(consoleErrors).toEqual([])
  })
})

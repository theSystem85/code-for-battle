import { test, expect } from '@playwright/test'
import { prepareRegressionScenario, observeSimulation, pollRegressionState } from './helpers/regressionScenario.js'
import { attachSpeedParity, beginSpeedParity, requestedSpeedParity } from './helpers/speedParity.js'

test('[E00030] enemy tank travels to its hospital, restores missing crew and releases medical return state', async({ page }, testInfo) => {
  const mode = requestedSpeedParity(testInfo, 'E00030')
  if (mode) {
    await page.addInitScript(() => {
      // The boot screen disappears after startup can unpause. Acquire tick
      // zero at publication, before AI scheduling acquires any phase.
      let published
      Object.defineProperty(window, 'gameState', {
        configurable: true, get: () => published,
        set(state) {
          published = state
          if (!state || !Object.hasOwn(state, 'simulationTime')) return
          Object.defineProperty(state, 'gamePaused', {
            configurable: true, enumerable: true, get: () => true, set: () => {}
          })
          window.__releaseHospitalAudit = () => {
            Object.defineProperty(state, 'gamePaused', { configurable: true, enumerable: true, writable: true, value: true })
          }
        }
      })
    })
  }
  await prepareRegressionScenario(page, 214)
  await page.evaluate(auditEnabled => {
    const r = window.__regression
    r.hospital = r.building('hospital', r.enemy, 24, 24)
    r.tank = r.unit('tank_v1', r.enemy, 24, 36)
    r.tank.crew = { driver: true, commander: true, loader: true, gunner: false }
    r.tank.health = r.tank.maxHealth
    r.startX = r.tank.x
    r.startY = r.tank.y
    if (auditEnabled) {
      const gs = window.gameState
      if (gs.simulationTime !== 0) throw Error('Hospital audit requires a pristine simulation clock')
      window.__releaseHospitalAudit()
      let assigned = null
      let admitted = null
      window.__cfbSpeedCaseRead = () => {
        const { hospital: h, tank: t } = r
        const tick = Math.round(gs.simulationTime * 60 / 1000)
        const travelled = Math.hypot(t.x - r.startX, t.y - r.startY) > 64
        const destination = t.moveTarget
        const receivingCare = h.healingUnits?.some(item => item.unitId === t.id) === true
        if (!assigned && t.returningToHospital === true && t.hospitalTarget?.id === h.id &&
          Number.isInteger(destination?.x) && Number.isInteger(destination?.y) &&
          destination.x >= 0 && destination.y >= 0 && destination.x < gs.mapGrid[0].length && destination.y < gs.mapGrid.length) {
          assigned = { tick, x: t.x, y: t.y, destination: { x: destination.x, y: destination.y } }
        }
        if (!admitted && travelled && receivingCare) admitted = { tick, x: t.x, y: t.y }
        return {
          terminal: Boolean(assigned && admitted && travelled && t.crew.gunner && !t.returningToHospital && !t.needsHospital),
          state: { assigned, admitted, tick, travelled, receivingCare, unit: {
            owner: t.owner, x: t.x, y: t.y, health: t.health, gas: t.gas, ammunition: t.ammunition,
            crew: { ...t.crew }, destination: destination ? { x: destination.x, y: destination.y } : null,
            path: t.path.map(({ x, y }) => ({ x, y })),
            returning: Boolean(t.returningToHospital), needsHospital: Boolean(t.needsHospital),
            correctHospital: t.hospitalTarget?.id === h.id
          }, hospital: { owner: h.owner, x: h.x, y: h.y, health: h.health, radius: h.serviceRadius } }
        }
      }
    } else {
      window.gameState.gamePaused = false
    }
  }, Boolean(mode))
  if (mode) {
    await beginSpeedParity(page, mode)
    await page.evaluate(() => { window.gameState.gamePaused = false })
    await page.waitForFunction(() => Boolean(window.__cfbSpeedCaseEvidence), null, { timeout: 60000 })
    await attachSpeedParity(page, testInfo, 'E00030', mode)
    return
  }
  const readHospitalState = () => {
    const r = window.__regression
    const gs = window.gameState
    const t = r.tank
    return { returning: t.returningToHospital === true, correctHospital: t.hospitalTarget?.id === r.hospital.id,
      tileDestination: Number.isInteger(t.moveTarget?.x) && Number.isInteger(t.moveTarget?.y) &&
        t.moveTarget.x >= 0 && t.moveTarget.y >= 0 && t.moveTarget.x < gs.mapGrid[0].length && t.moveTarget.y < gs.mapGrid.length,
      travelled: Math.hypot(t.x - r.startX, t.y - r.startY) > 64,
      receivingTreatment: r.hospital.healingUnits?.some(h => h.unitId === t.id) === true,
      healed: t.crew.gunner === true, released: !t.returningToHospital && !t.needsHospital,
      x: t.x, y: t.y, crew: t.crew, destination: t.moveTarget, path: t.path,
      hospital: { x: r.hospital.x, y: r.hospital.y, width: r.hospital.width, height: r.hospital.height,
        owner: r.hospital.owner, health: r.hospital.health, radius: r.hospital.serviceRadius, healing: r.hospital.healingUnits },
      target: t.target?.id, gas: t.gas, simulationTime: gs.simulationTime, paused: gs.gamePaused }
  }
  await pollRegressionState(page, 'Enemy AI must assign its hospital with a tile destination', readHospitalState,
    { returning: true, correctHospital: true, tileDestination: true })
  await pollRegressionState(page, 'Tank must physically travel into the hospital service radius', readHospitalState,
    { travelled: true, receivingTreatment: true }, 60000)
  // Healing takes 10,000 simulation milliseconds, not 10 seconds of browser wall time.
  await observeSimulation(page, 11000)
  await pollRegressionState(page, 'Hospital must restore the gunner and AI must release its medical state', readHospitalState,
    { healed: true, released: true })
  const final = await page.evaluate(readHospitalState)
  expect(final, `Hospital completion: ${JSON.stringify(final)}`).toMatchObject({ travelled: true, healed: true, released: true })
})

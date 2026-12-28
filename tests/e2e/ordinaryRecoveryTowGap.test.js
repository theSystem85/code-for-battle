import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

const headings = [{ name: 'east', angle: 0 }, { name: 'west', angle: Math.PI }, { name: 'south', angle: Math.PI / 2 }, { name: 'diagonal', angle: Math.PI / 4 }]

async function checkOrdinaryTow(page, info, viewport, dynamic = false) {
  await page.setViewportSize(viewport)
  await prepareRegressionScenario(page, 821, 64, 90000)
  const attached = await page.evaluate(async() => {
    const { registerUnitWreck } = await import('/src/game/unitWreckManager.js')
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { createBuilding, placeBuilding } = await import('/src/buildings.js')
    const { updateRecoveryTankLogic } = await import('/src/game/recoveryTankSystem.js')
    const { assignRecoveryTankToWreck } = await import('/src/input/unitCommands/utilityQueue.js')
    const state = window.gameState
    const fixture = window.__regression
    state.shadowOfWarEnabled = false
    // Use the open portion of the real seeded map for unoccluded visual QA.
    state.scrollOffset.x = 30 * 32
    state.scrollOffset.y = 14 * 32
    const tank = createUnit({ id: fixture.human, owner: fixture.human }, 'recoveryTank', 36, 20, { id: 'ordinary-tow-recovery-fixture' })
    state.units.push(tank)
    updateUnitOccupancy(tank, -1, -1, state.occupancyMap)
    tank.direction = 0
    const wreck = registerUnitWreck({ id: 'ordinary-tow-tanker-fixture', type: 'tankerTruck', owner: fixture.human,
      x: 35 * 32, y: 20 * 32, health: 0, maxHealth: 100, direction: Math.PI }, state)
    const workshop = Object.assign(createBuilding('vehicleWorkshop', 35, 30), { owner: fixture.human, constructionFinished: true })
    state.buildings.push(workshop)
    placeBuilding(workshop, state.mapGrid, state.occupancyMap, { recordTransition: false })
    // Use the real ordinary recovery command and authoritative service tick.
    const started = assignRecoveryTankToWreck(tank, wreck, state.mapGrid, { mode: 'tow', suppressNotifications: true })
    updateRecoveryTankLogic(state.units, state, 16)
    window.__ordinaryTowFixture = { tank, wreck }
    const renderer = window.gameInstance.renderer.unitRenderer
    const original = renderer.renderTowCable.bind(renderer)
    window.__towMainDraws = 0
    renderer.renderTowCable = (ctx, unit, scrollOffset) => {
      if (ctx.canvas.id === 'gameCanvas' && unit.id === tank.id && unit.towedWreck?.towedBy === unit.id) window.__towMainDraws++
      return original(ctx, unit, scrollOffset)
    }
    // Paused game frames are dirty-driven. Request the existing synchronous
    // real-map snapshot renderer (no simulation step or alternative painter).
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return { started, attached: tank.towedWreck === wreck, owner: wreck.owner === tank.owner, state: tank.recoveryTask?.state,
      distance: Math.hypot(wreck.x - tank.x, wreck.y - tank.y), direction: wreck.direction }
  })
  expect(attached).toMatchObject({ started: true, attached: true, owner: true, state: 'towingToWorkshop', direction: 0 })
  expect(attached.distance).toBeCloseTo(48)
  await expect.poll(() => page.evaluate(() => window.__towMainDraws), { timeout: 10000 }).toBeGreaterThan(0)

  for (const { name, angle } of headings) {
    const pose = await page.evaluate(async angle => {
      const { updateRecoveryTankLogic } = await import('/src/game/recoveryTankSystem.js')
      const { movableOccupancyCount } = await import('/src/game/occupancyTags.js')
      const { getTowStrapGeometry, getOrdinaryTowAnchorFractions } = await import('/src/rendering/towStrapVisual.js')
      const { tank, wreck } = window.__ordinaryTowFixture
      const state = window.gameState
      tank.direction = angle
      updateRecoveryTankLogic(state.units, state, 16)
      window.__towMainDraws = 0
      window.gameInstance.gameLoop.renderUpdateSnapshot()
      const canvas = document.getElementById('gameCanvas')
      const ctx = canvas.getContext('2d')
      const tx = tank.x + 16 - state.scrollOffset.x, ty = tank.y + 16 - state.scrollOffset.y
      const wx = wreck.x + 16 - state.scrollOffset.x, wy = wreck.y + 16 - state.scrollOffset.y
      const shape = getTowStrapGeometry(tx, ty, wx, wy, 32, getOrdinaryTowAnchorFractions(wreck.unitType))
      // Actual game canvas pixels along the exposed flexible webbing, using
      // the canvas backing resolution rather than a synthetic art panel.
      const scale = ctx.getTransform().a || 1
      const x0 = Math.max(0, Math.floor((Math.min(shape.ax, shape.bx, shape.cx) - 4) * scale))
      const y0 = Math.max(0, Math.floor((Math.min(shape.ay, shape.by, shape.cy) - 4) * scale))
      const x1 = Math.min(canvas.width, Math.ceil((Math.max(shape.ax, shape.bx, shape.cx) + 4) * scale))
      const y1 = Math.min(canvas.height, Math.ceil((Math.max(shape.ay, shape.by, shape.cy) + 4) * scale))
      const pixels = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data
      let webbing = 0
      for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i] - 107) <= 3 && Math.abs(pixels[i + 1] - 99) <= 3 && Math.abs(pixels[i + 2] - 83) <= 3) webbing++
      return { position: [tank.x, tank.y, wreck.x, wreck.y], distance: Math.hypot(wreck.x - tank.x, wreck.y - tank.y),
        direction: wreck.direction, attached: tank.towedWreck === wreck && wreck.towedBy === tank.id,
        tileMatches: wreck.tileX === Math.floor((wreck.x + 16) / 32) && wreck.tileY === Math.floor((wreck.y + 16) / 32),
        occupantCount: movableOccupancyCount(state.occupancyMap[wreck.tileY][wreck.tileX]),
        anchorGap: Math.hypot(shape.ax - shape.bx, shape.ay - shape.by), webbing,
        mainDraws: window.__towMainDraws }
    }, angle)
    expect(pose).toMatchObject({ attached: true, tileMatches: true })
    expect(pose.distance).toBeCloseTo(48)
    expect(pose.direction).toBeCloseTo(angle)
    expect(pose.anchorGap).toBeCloseTo(19.5)
    expect(pose.occupantCount).toBeGreaterThan(0)
    expect(pose.mainDraws).toBeGreaterThan(0)
    expect(pose.webbing).toBeGreaterThan(0)
    await page.screenshot({ path: info.outputPath(`tow-open-${name}.png`) })
    const clip = await page.evaluate(() => {
      const { tank, wreck } = window.__ordinaryTowFixture
      const state = window.gameState
      const rect = document.getElementById('gameCanvas').getBoundingClientRect()
      const tx = rect.left + tank.x + 16 - state.scrollOffset.x
      const wx = rect.left + wreck.x + 16 - state.scrollOffset.x
      const ty = rect.top + tank.y + 16 - state.scrollOffset.y
      const wy = rect.top + wreck.y + 16 - state.scrollOffset.y
      return { x: Math.floor(Math.min(tx, wx) - 25), y: Math.floor(Math.min(ty, wy) - 25),
        width: Math.ceil(Math.abs(tx - wx) + 50), height: Math.ceil(Math.abs(ty - wy) + 50) }
    })
    await page.screenshot({ path: info.outputPath(`tow-pair-${name}.png`), clip })
  }
  if (dynamic) {
    const turn = await page.evaluate(async() => {
      const { updateRecoveryTankLogic } = await import('/src/game/recoveryTankSystem.js')
      const { getTowStrapGeometry, getOrdinaryTowAnchorFractions } = await import('/src/rendering/towStrapVisual.js')
      const { tank, wreck } = window.__ordinaryTowFixture
      const state = window.gameState
      tank.direction = 0
      updateRecoveryTankLogic(state.units, state, 16)
      tank.x += 3
      tank.y += 3
      tank.direction = Math.PI / 4
      updateRecoveryTankLogic(state.units, state, 16)
      window.gameInstance.gameLoop.renderUpdateSnapshot()
      const shape = getTowStrapGeometry(tank.x, tank.y, wreck.x, wreck.y, 32, getOrdinaryTowAnchorFractions(wreck.unitType), { start: tank.direction, end: wreck.direction })
      return { lag: tank.direction - wreck.direction, gap: Math.hypot(shape.ax - shape.bx, shape.ay - shape.by), distance: Math.hypot(tank.x - wreck.x,tank.y - wreck.y) }
    })
    expect(turn.lag).toBeGreaterThan(0.01)
    expect(turn.gap).toBeGreaterThanOrEqual(16)
    expect(turn.distance).toBeGreaterThanOrEqual(48)
    await page.screenshot({ path: info.outputPath('tow-articulated-turn.png') })
  }
  const detached = await page.evaluate(async() => {
    const { cancelRecoveryTask } = await import('/src/input/unitCommands/utilityQueue.js')
    const { tank, wreck } = window.__ordinaryTowFixture
    const before = [wreck.x, wreck.y]
    cancelRecoveryTask(tank)
    window.__towMainDraws = 0
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    const renderer = window.gameInstance.renderer.unitRenderer
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 96
    const ctx = canvas.getContext('2d')
    // Also cover a stale recovery reference after detach: no decorative paint.
    renderer.renderTowCable(ctx, { ...tank, towedWreck: wreck }, { x: tank.x - 48, y: tank.y - 48 })
    return { positionUnchanged: before[0] === wreck.x && before[1] === wreck.y, cleared: !tank.towedWreck && !wreck.towedBy,
      mainDraws: window.__towMainDraws, stalePaint: ctx.getImageData(0, 0, 96, 96).data.some(value => value !== 0) }
  })
  expect(detached).toEqual({ positionUnchanged: true, cleared: true, mainDraws: 0, stalePaint: false })
  await page.screenshot({ path: info.outputPath('tow-detached.png') })
}

test('[E15170] ordinary recovery command renders separated vehicle artwork and calibrated B strap on the desktop map', async({ page }, info) => {
  test.setTimeout(180000)
  await checkOrdinaryTow(page, info, { width: 900, height: 600 })
})

test.describe('portrait ordinary recovery towing', () => {
  test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  test('[E15171] ordinary recovery command renders separated vehicle artwork and calibrated B strap on the phone map', async({ page }, info) => {
    test.setTimeout(180000)
    await checkOrdinaryTow(page, info, { width: 390, height: 844 })
  })
})

test('[E99840] actual recovery map renders an articulated moving turn and a clear strap', async({ page }, info) => {
  test.setTimeout(180000)
  await checkOrdinaryTow(page, info, { width: 900, height: 600 }, true)
})

test('[E99841] living ordinary recovery command shows a trailing connected service vehicle', async({ page }, info) => {
  test.setTimeout(180000)
  await page.setViewportSize({ width: 900, height: 600 })
  await prepareRegressionScenario(page, 821, 64, 90000)
  const result = await page.evaluate(async() => {
    const { createUnit, updateUnitOccupancy } = await import('/src/units.js')
    const { handleRecoveryTowCommand } = await import('/src/input/unitCommands/supportCommands.js')
    const { updateRecoveryTankLogic } = await import('/src/game/recoveryTankSystem.js')
    const { getCrewlessOrder } = await import('/src/game/crewlessRetrofits.js')
    const { getTowStrapGeometry, getOrdinaryTowAnchorFractions } = await import('/src/rendering/towStrapVisual.js')
    const state = window.gameState
    const owner = window.__regression.human
    state.shadowOfWarEnabled = false
    state.scrollOffset.x = 30 * 32
    state.scrollOffset.y = 14 * 32
    const tank = createUnit({ id: owner, owner }, 'recoveryTank', 36, 20, { id: 'living-tow-fixture' })
    const cargo = createUnit({ id: owner, owner }, 'tankerTruck', 35, 20, { id: 'living-cargo-fixture' })
    cargo.crew = { ...cargo.crew, driver: false, commander: false }
    state.units.push(tank, cargo)
    updateUnitOccupancy(tank, -1, -1, state.occupancyMap)
    updateUnitOccupancy(cargo, -1, -1, state.occupancyMap)
    tank.direction = 0
    handleRecoveryTowCommand({}, [tank], cargo)
    updateRecoveryTankLogic(state.units, state, 16)
    const initialDistance = Math.hypot(tank.x - cargo.x, tank.y - cargo.y)
    const old = [cargo.x, cargo.y]
    tank.x += 3
    tank.y += 3
    tank.direction = Math.PI / 4
    updateRecoveryTankLogic(state.units, state, 16)
    const renderer = window.gameInstance.renderer.unitRenderer
    const oldDraw = renderer.renderTowCable.bind(renderer)
    let rendered = 0, actualStrapStrokes = 0
    renderer.renderTowCable = (ctx, unit, scrollOffset) => {
      if (ctx.canvas.id !== 'gameCanvas' || unit !== tank || unit.towedUnit !== cargo) return oldDraw(ctx, unit, scrollOffset)
      rendered++
      const originalStroke = ctx.stroke
      ctx.stroke = function(...args) {
        if (ctx.strokeStyle === '#6b6353') actualStrapStrokes++
        return originalStroke.apply(ctx, args)
      }
      try { return oldDraw(ctx, unit, scrollOffset) } finally { ctx.stroke = originalStroke }
    }
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    const shape = getTowStrapGeometry(tank.x, tank.y, cargo.x, cargo.y, 32, getOrdinaryTowAnchorFractions(cargo.type), { start: tank.direction, end: cargo.direction })
    const canvas = document.getElementById('gameCanvas')
    const ctx = canvas.getContext('2d')
    const scale = ctx.getTransform().a || 1
    const x0 = Math.floor((Math.min(shape.ax, shape.bx, shape.cx) - state.scrollOffset.x - 4) * scale)
    const y0 = Math.floor((Math.min(shape.ay, shape.by, shape.cy) - state.scrollOffset.y - 4) * scale)
    const x1 = Math.ceil((Math.max(shape.ax, shape.bx, shape.cx) - state.scrollOffset.x + 4) * scale)
    const y1 = Math.ceil((Math.max(shape.ay, shape.by, shape.cy) - state.scrollOffset.y + 4) * scale)
    const pixels = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data
    let webbing = 0
    for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i] - 107) <= 3 && Math.abs(pixels[i + 1] - 99) <= 3 && Math.abs(pixels[i + 2] - 83) <= 3) webbing++
    window.__livingTow = { tank, cargo, handleRecoveryTowCommand }
    return { initialDistance, attached: tank.towedUnit === cargo && cargo.towedBy === tank, moved: old[0] !== cargo.x || old[1] !== cargo.y, lag: tank.direction - cargo.direction, gap: Math.hypot(shape.ax - shape.bx, shape.ay - shape.by), rendered, webbing, actualStrapStrokes, retrofitRejected: getCrewlessOrder(cargo, {}, [], []).ok === false }
  })
  expect(result).toMatchObject({ attached: true, moved: true, retrofitRejected: true })
  expect(result.initialDistance).toBeCloseTo(48)
  expect(result.lag).toBeGreaterThan(0.01)
  expect(result.gap).toBeGreaterThanOrEqual(16)
  expect(result.rendered).toBeGreaterThan(0)
  expect(result.actualStrapStrokes).toBeGreaterThanOrEqual(3)
  await page.screenshot({ path: info.outputPath('living-tow-articulated.png') })
  // Simulate repeated small carrier steps into a blocked turning envelope.
  // The actual recovery tick must stop rather than leave the living cargo
  // behind and stretch the strap or snap it to the other side.
  const obstruction = await page.evaluate(async() => {
    const { updateRecoveryTankLogic } = await import('/src/game/recoveryTankSystem.js')
    const { addFixedOccupancy } = await import('/src/game/occupancyTags.js')
    const { tank, cargo } = window.__livingTow
    const state = window.gameState
    const before = [tank.x, tank.y, cargo.x, cargo.y, tank.direction]
    for (let y = 18; y <= 22; y++) state.occupancyMap[y][38] = addFixedOccupancy(state.occupancyMap[y][38])
    let maxDistance = 0, minDistance = Infinity, attached = true, stopped = true
    for (let i = 0; i < 6; i++) {
      tank.x += 3
      tank.direction = Math.PI
      tank.path = [{ x: 38, y: 20 }]
      tank.moveTarget = { x: 38 * 32, y: 20 * 32 }
      updateRecoveryTankLogic(state.units, state, 16)
      const gap = Math.hypot(tank.x - cargo.x, tank.y - cargo.y)
      maxDistance = Math.max(maxDistance, gap)
      minDistance = Math.min(minDistance, gap)
      attached &&= tank.towedUnit === cargo && cargo.towedBy === tank
      stopped &&= !tank.path.length && !tank.moveTarget && tank.movement.currentSpeed === 0
    }
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return { maxDistance, minDistance, attached, stopped, unchanged: [tank.x, tank.y, cargo.x, cargo.y, tank.direction].every((v, i) => v === before[i]) }
  })
  expect(obstruction).toMatchObject({ attached: true, stopped: true, unchanged: true })
  expect(obstruction.maxDistance).toBeLessThanOrEqual(49.6 + 0.001)
  expect(obstruction.minDistance).toBeGreaterThanOrEqual(48 - 0.001)
  await page.screenshot({ path: info.outputPath('living-tow-blocked-turn.png') })
  const release = await page.evaluate(() => {
    const { tank, cargo, handleRecoveryTowCommand } = window.__livingTow
    const retained = [cargo.x, cargo.y]
    handleRecoveryTowCommand({}, [tank], cargo)
    window.gameInstance.gameLoop.renderUpdateSnapshot()
    return !tank.towedUnit && !cargo.towedBy && cargo.x === retained[0] && cargo.y === retained[1]
  })
  expect(release).toBe(true)
})

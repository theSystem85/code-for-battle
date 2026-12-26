import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E14970] enforces research for another faction and completes an ordinary building queue on the map', async({ page }) => {
  test.setTimeout(180000)
  await page.addInitScript(() => {
    localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=11')
  await page.waitForFunction(() => window.gameInstance?.eventHandlers && window.gameInstance?.gameLoop)
  await waitForLoadingScreenHidden(page)
  const skipTutorial = page.getByRole('button', { name: 'Skip tutorial', exact: true })
  if (await skipTutorial.isVisible()) await skipTutorial.click()

  // Isolated fixture inside the actual browser/game runtime: no units, hostile
  // interactions or model calls. Drive the existing authoritative construction
  // queue and tick entry point manually so the result does not depend on AI
  // battle/opening priorities or a random map base layout.
  const result = await page.evaluate(async() => {
    const { gameState: state } = await import('/src/gameState.js')
    const { createBuilding, placeBuilding, buildingData } = await import('/src/buildings.js')
    const { applyGameTickOutput } = await import('/src/ai-api/applier.js')
    const { updateAIPlayer } = await import('/src/ai/enemyAIPlayer.js')
    const { applyPerkPurchase, grantPerkStars, getPerkLedger, resetPerkState } = await import('/src/perks/perkState.js')
    const { nextOrdinaryResearchInfrastructure } = await import('/src/production/ordinaryResearchInfrastructure.js')
    const owner = 'player2'
    const buildings = []
    const map = Array.from({ length: 64 }, () => Array.from({ length: 64 }, () => ({ type: 'land' })))
    const occupancy = map.map(row => row.map(() => 0))
    Object.assign(state, { gamePaused: true, humanPlayer: 'player1', buildings, mapGrid: map, occupancyMap: occupancy,
      mapTilesX: 64, mapTilesY: 64, enemyPowerSupply: 10000, enemyBuildSpeedModifier: 1,
      partyStates: [{ partyId: 'player1', aiActive: false }, { partyId: owner, aiActive: true, llmControlled: true }],
      llmStrategic: { buildQueuesByPlayer: {}, unitQueuesByPlayer: {} } })
    resetPerkState()
    const fixture = (type, x, y, finished = true) => {
      const building = Object.assign(createBuilding(type, x, y), { owner, constructionFinished: finished })
      buildings.push(building)
      placeBuilding(building, map, occupancy, { recordTransition: false })
      return building
    }
    const yard = Object.assign(fixture('constructionYard', 5, 5), { budget: 50000 })
    const center = fixture('technologyResearchCenter', 11, 5, false)
    fixture('radarStation', 17, 5)
    fixture('commandCenter', 23, 5)
    fixture('powerPlant', 29, 5)
    grantPerkStars({ owner }, 11)
    const factories = [yard]
    const request = (type, x, y) => applyGameTickOutput(state, {
      protocolVersion: '1.0', tick: state.frameCount || 0,
      actions: [{ actionId: `fixture-${type}`, type: 'build_place', buildingType: type, tilePosition: { x, y, space: 'tile' } }]
    }, { playerId: owner, buildings, factories, units: [], mapGrid: map, money: yard.budget, onMoneyChange: nextBudget => { yard.budget = nextBudget } })
    const deniedUnfinished = [applyPerkPurchase(owner, 'tc.foundation'), request('spaceshipFactory', 10, 15).rejected]
    const before = yard.budget
    center.constructionFinished = true
    const purchases = ['tc.foundation', 'tc.autonomy', 'tc.orbit', 'tc.orbit.solar'].map(perk => applyPerkPurchase(owner, perk))
    const firstEligible = nextOrdinaryResearchInfrastructure(buildings, owner, yard.budget)
    const initialStarLedger = getPerkLedger(owner)
    const otherStarLedger = getPerkLedger('player1')
    const orders = [['aiCenter', 11, 10], ['rocketLaunchBase', 17, 9], ['spaceshipFactory', 23, 10]]
    let now = 10000
    const construction = []
    for (const [type, x, y] of orders) {
      const accepted = request(type, x, y)
      updateAIPlayer(owner, [], factories, [], map, state, occupancy, now, [])
      const pending = { type: yard.currentlyBuilding, duration: yard.buildDuration, budget: yard.budget }
      now += yard.buildDuration + 1
      updateAIPlayer(owner, [], factories, [], map, state, occupancy, now, [])
      const placed = buildings.find(b => b.type === type && b.owner === owner)
      construction.push({ type, accepted: accepted.accepted.length, pending, placed: Boolean(placed),
        owner: placed?.owner, mapOwns: placed && map[placed.y][placed.x].building === placed,
        finishedQueue: state.llmStrategic.buildQueuesByPlayer[owner].at(-1).status,
        failReason: state.llmStrategic.buildQueuesByPlayer[owner].at(-1).failReason })
      if (placed) placed.constructionFinished = true // fixture advances the ordinary construction visual stage
      now += 1
    }
    const payloadRejected = request('civilianSolarArray', 31, 15).rejected
    return { deniedUnfinished, before, purchases, firstEligible, initialStarLedger, otherStarLedger, construction, finalBudget: yard.budget,
      expectedCost: orders.reduce((sum, [type]) => sum + buildingData[type].cost, 0), payloadRejected,
      phantomPlaced: buildings.some(b => b.type === 'civilianSolarArray') }
  })
  expect(result.deniedUnfinished[0]).toEqual({ ok: false, reason: 'noResearchCenter' })
  expect(result.deniedUnfinished[1]).toMatchObject([{ reason: 'TECH_TREE_LOCKED' }])
  expect(result.purchases).toEqual(Array(4).fill({ ok: true }))
  expect(result.firstEligible).toBe('aiCenter')
  expect(result.initialStarLedger).toMatchObject({ earned: 11, spent: 11, available: 0 })
  expect(result.otherStarLedger).toMatchObject({ earned: 0, spent: 0, available: 0 })
  for (const entry of result.construction) {
    expect(entry).toMatchObject({ accepted: 1, placed: true, owner: 'player2', mapOwns: true, finishedQueue: 'completed' })
    expect(entry.pending.type).toBe(entry.type)
    expect(entry.pending.duration).toBeGreaterThan(0)
  }
  expect(result.finalBudget).toBe(result.before - result.expectedCost)
  expect(result.payloadRejected).toMatchObject([{ reason: 'TECH_TREE_LOCKED' }])
  expect(result.phantomPlaced).toBe(false)
})

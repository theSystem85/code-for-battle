import { test, expect, devices } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

// Isolated local fixture for the own-party JEV economy plan/history panel
// (FEAT-dacf90eb0ea04068ba06db44f771563c, #1391). The synthetic JEV settings
// only configure the local display pool used by the existing party controller
// picker; no endpoint is contacted and no credentials are involved.
const syntheticJevSettings = {
  endpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434' },
  economicModelPool: [{
    key: 'ollama:llama3.2:3b',
    provider: 'ollama',
    model: 'llama3.2:3b',
    displayName: 'Llama 3.2 Ordinary'
  }]
}

async function seedOrdinaryEconomyFixture(page) {
  const attemptedEndpoints = []
  await page.route('http://localhost:11434/**', route => {
    attemptedEndpoints.push(route.request().url())
    return route.abort()
  })
  page.__jevAttemptedEndpoints = attemptedEndpoints
  await page.addInitScript(settings => {
    const tutorialOff = JSON.stringify({ showTutorial: false, speechEnabled: false })
    const tutorialDone = JSON.stringify({ completed: true, stepIndex: 0 })
    localStorage.setItem('tutorial-settings', tutorialOff)
    localStorage.setItem('tutorial-progress', tutorialDone)
    localStorage.setItem('rts_tutorial_settings', tutorialOff)
    localStorage.setItem('rts_tutorial_progress', tutorialDone)
    localStorage.setItem('rts_jev_settings', JSON.stringify(settings))
    localStorage.setItem('rts_llm_settings', JSON.stringify({
      strategic: { enabled: false, tickSeconds: 60, provider: 'openai', verbosity: 'minimal', maxActions: 50 },
      commentary: { enabled: false, provider: 'openai', promptOverride: '', ttsEnabled: true, voiceName: '' },
      providers: {
        openai: { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: '', riskAccepted: false },
        ollama: { apiKey: '', baseUrl: 'http://localhost:11434', model: 'llama3.2:3b', riskAccepted: false }
      },
      strategicModelPool: []
    }))
  }, syntheticJevSettings)

  await page.goto('/?seed=11&tutorial=0')
  await waitForLoadingScreenHidden(page)
  await page.waitForFunction(() => Boolean(
    window.gameState?.gameStarted && window.cheatSystem && window.gameInstance?.units
  ), null, { timeout: 30000 })
  await page.evaluate(() => {
    document.querySelector('[data-tutorial-action="skip"]')?.click()
    document.getElementById('benchmarkModalCloseBtn')?.click()
    document.getElementById('benchmarkModalCloseFooterBtn')?.click()
  })
}

async function selectJevForOwnParty(page) {
  const humanPlayer = await page.evaluate(() => window.gameState.humanPlayer || 'player1')
  const ownSelect = page.locator(`[data-testid="multiplayer-llm-select-${humanPlayer}"]`)
  await expect(ownSelect).toBeVisible()
  await ownSelect.selectOption('jev:ollama:llama3.2:3b')
  await expect.poll(async() => page.evaluate(playerId => {
    const party = window.gameState.partyStates?.find(p => p.partyId === playerId)
    return {
      jevEconomicModelKey: party?.jevEconomicModelKey ?? null,
      jevEconomicPilotDisplayOnly: party?.jevEconomicPilotDisplayOnly === true
    }
  }, humanPlayer)).toEqual({
    jevEconomicModelKey: 'ollama:llama3.2:3b',
    jevEconomicPilotDisplayOnly: true
  })
  return humanPlayer
}

async function clickOwnConstructionYard(page) {
  const point = await page.evaluate(async() => {
    const gs = window.gameState
    const yard = (gs.factories || []).find(f =>
      f.type === 'constructionYard' && f.owner === (gs.humanPlayer || 'player1') && f.health > 0)
    if (!yard) throw new Error('No own construction yard available')
    const canvas = document.getElementById('gameCanvas')
    const rect = canvas.getBoundingClientRect()
    gs.scrollOffset.x = Math.max(0, (yard.x + yard.width / 2) * 32 - rect.width / 2)
    gs.scrollOffset.y = Math.max(0, (yard.y + yard.height / 2) * 32 - rect.height / 2)
    // Let the camera clamp to map edges before resolving screen coordinates.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return {
      x: rect.left + (yard.x + yard.width / 2) * 32 - gs.scrollOffset.x,
      y: rect.top + (yard.y + yard.height / 2) * 32 - gs.scrollOffset.y
    }
  })
  await page.mouse.click(point.x, point.y)
}

async function expectOwnEconomyPanel(page) {
  const panel = page.locator('[data-testid="jev-economy-info-panel"]')
  await expect(panel).toHaveClass(/money-tooltip--visible/)
  // Existing picker identity, clearly labelled as the display-only pilot.
  await expect(panel.locator('[data-testid="jev-economy-controller-identity"]'))
    .toContainText('Llama 3.2 Ordinary')
  await expect(panel).toContainText('Display-only pilot')
  // A picker selection alone never produces a pilot receipt.
  await expect(panel.locator('[data-testid="jev-economy-jev-plan"]'))
    .toContainText('Unavailable')
  await expect(panel.locator('[data-testid="jev-economy-jev-history"]'))
    .toContainText('Unavailable')
  // Own data is surfaced with explicit source labels and empty states.
  await expect(panel.locator('[data-testid="jev-economy-own-plan-source"]'))
    .toContainText('local game data')
  await expect(panel.locator('[data-testid="jev-economy-own-plan"]'))
    .toContainText('Your ordinary construction queue is empty.')
  await expect(panel.locator('[data-testid="jev-economy-own-history-source"]'))
    .toContainText('completion ledger')
  await expect(panel.locator('[data-testid="jev-economy-own-history"]'))
    .toContainText('0 buildings, 0 service units')
  await expect(panel.locator('[data-testid="jev-economy-footnote"]'))
    .toContainText('Own data only')
  expect(page.__jevAttemptedEndpoints).toEqual([])
  return panel
}

async function clickEmptyGroundNear(page) {
  const point = await page.evaluate(() => {
    const gs = window.gameState
    const humanPlayer = gs.humanPlayer || 'player1'
    const yard = (gs.factories || []).find(f => f.type === 'constructionYard' && f.owner === humanPlayer)
    if (!yard) throw new Error('No own construction yard available')
    const canvas = document.getElementById('gameCanvas')
    const rect = canvas.getBoundingClientRect()
    // The deselect click lands on a tile the rally-point logic accepts, i.e.
    // an unoccupied tile of the authoritative occupancy map.
    const occupied = (tx, ty) => Boolean(gs.occupancyMap?.[ty]?.[tx])
    gs.scrollOffset.x = Math.max(0, (yard.x + yard.width / 2) * 32 - rect.width / 2)
    gs.scrollOffset.y = Math.max(0, (yard.y + yard.height / 2) * 32 - rect.height / 2)
    for (let radius = 5; radius <= 14; radius++) {
      for (const [dx, dy] of [[radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
        const tx = yard.x + dx
        const ty = yard.y + dy
        if (tx < 2 || ty < 2) continue
        if (occupied(tx, ty)) continue
        const screenX = rect.left + (tx + 0.5) * 32 - gs.scrollOffset.x
        const screenY = rect.top + (ty + 0.5) * 32 - gs.scrollOffset.y
        if (screenX < rect.left + 4 || screenY < rect.top + 4 ||
            screenX > rect.right - 4 || screenY > rect.bottom - 4) continue
        return { x: screenX, y: screenY }
      }
    }
    throw new Error('No empty ground tile found near the construction yard')
  })
  await page.mouse.click(point.x, point.y)
}

test('[E99553] shows the own JEV economy plan/history panel for the selected construction yard on desktop', async({ page }) => {
  test.setTimeout(120000)
  await seedOrdinaryEconomyFixture(page)
  await selectJevForOwnParty(page)
  await clickOwnConstructionYard(page)
  const panel = await expectOwnEconomyPanel(page)

  // Deselecting on empty ground hides the panel again.
  await clickEmptyGroundNear(page)
  await expect(panel).not.toHaveClass(/money-tooltip--visible/)

  // Re-selecting the own yard re-opens the panel with the same labelled content.
  await clickOwnConstructionYard(page)
  await expectOwnEconomyPanel(page)
})

test('[E99554] shows the own JEV economy plan/history panel on phone width', async({ browser }) => {
  test.setTimeout(120000)
  const context = await browser.newContext({
    ...devices['iPhone 13']
  })
  const page = await context.newPage()
  await seedOrdinaryEconomyFixture(page)
  await selectJevForOwnParty(page)
  await clickOwnConstructionYard(page)
  const panel = await expectOwnEconomyPanel(page)

  // The panel must stay inside the phone viewport.
  const box = await panel.boundingBox()
  const viewport = page.viewportSize()
  expect(box).not.toBeNull()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)

  await context.close()
})

test('[E99790] own yard shows the actual pilot request and queue completion from Runtime settings', async({ page }) => {
  test.setTimeout(120000)
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.addInitScript(() => {
    const original = window.fetch
    window.pilotChoices = []
    window.fetch = async(url, init) => {
      if (String(url) !== 'http://127.0.0.1:8021/v1/decide') return original(url, init)
      const { options } = JSON.parse(init.body)
      const choice = 'review power supply'
      const index = options.indexOf(choice)
      window.pilotChoices.push(choice)
      return Response.json({ options, choice, choice_index: index, probabilities: options.map((_, i) => Number(i === index)) })
    }
  })
  await page.goto('/?seed=23&size=64&players=2&tutorial=0')
  await waitForLoadingScreenHidden(page)
  await page.waitForFunction(() => window.gameState?.gameStarted)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
  await page.locator('#jevEndpointProvider').selectOption('jev-decision')
  await page.locator('#jevEndpointBaseUrl').fill('http://127.0.0.1:8021')
  await page.locator('#jevEndpointModel').fill('JEV-test-identity')
  await page.locator('#jevOwnEconomyPilot').check()
  await page.locator('#configModalCloseBtn').click()
  await clickOwnConstructionYard(page)
  const panel = page.getByTestId('jev-economy-info-panel')
  await expect(panel).toHaveClass(/money-tooltip--visible/)
  await expect(panel.getByTestId('jev-economy-jev-history')).toContainText('Unavailable')
  await expect(panel.getByTestId('jev-planned-units')).toContainText('Unavailable')
  await expect(panel.getByTestId('jev-map-activity')).toContainText('Unavailable')
  await expect(panel.getByTestId('jev-direct-control')).toContainText('Unavailable')
  await page.evaluate(() => {
    // Only the starting power balance is synthetic. The live pilot and
    // production controller must submit and finish the order themselves.
    Object.assign(window.gameState, { playerPowerConsumption: 150, playerTotalPowerProduction: 100, playerPowerSupply: -50, gamePaused: false })
  })
  await expect.poll(() => page.evaluate(() => window.pilotChoices), { timeout: 15000 }).toEqual(['review power supply'])
  const receipt = panel.getByTestId('jev-pilot-receipt').first()
  await expect(receipt).toContainText(/\d+\.\d+s · Power Plant · Accepted/)
  await expect(panel.getByTestId('jev-economy-controller')).toContainText('Ordinary pilot setting: jev-decision · JEV-test-identity')
  await expect(receipt).toContainText('JEV-test-identity')
  await expect(panel.getByTestId('jev-economy-jev-plan')).toContainText('Proposed Power Plant')
  await expect(receipt).toContainText(/Completed \d+\.\d+s/, { timeout: 60000 })
  await expect(page.locator('.production-button[data-building-type="powerPlant"]')).toHaveClass(/ready-for-placement/)
  await expect(panel.getByTestId('jev-pilot-receipt')).toHaveCount(1)
  await page.reload()
  await waitForLoadingScreenHidden(page)
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameState.simulationTime > 500)
  await clickOwnConstructionYard(page)
  await expect(panel).toHaveClass(/money-tooltip--visible/)
  await expect(panel.getByTestId('jev-economy-jev-history')).toContainText('Unavailable')
  await expect(panel.getByTestId('jev-pilot-receipt')).toHaveCount(0)
})

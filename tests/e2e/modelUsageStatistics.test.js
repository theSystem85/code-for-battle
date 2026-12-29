import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99977] actual ordinary pilot receipt counts tokens in the game settings and isolates sessions', async({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch
    window.ordinaryChoices = []
    window.fetch = async(url, options) => {
      if (!String(url).endsWith('127.0.0.1:8021/v1/decide')) return original(url, options)
      const body = JSON.parse(options.body)
      window.ordinaryChoices.push(body)
      const choice = 'review power supply'
      const index = body.options.indexOf(choice)
      return Response.json({ options:body.options, probabilities:body.options.map((_,i) => i === index ? 1 : 0), choice, choice_index:index,
        prompt_tokens:74, generated_tokens:0 })
    }
  })
  await prepareRegressionScenario(page,521,64,60000)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
  await page.locator('#jevEndpointProvider').selectOption('jev-decision')
  await page.locator('#jevEndpointBaseUrl').fill('http://127.0.0.1:8021')
  await page.locator('#jevEndpointModel').fill('JEV-test-identity')
  await page.locator('#jevOwnEconomyPilot').check()
  await page.locator('#configModalCloseBtn').click()
  await page.evaluate(async() => {
    const { productionQueue } = await import('/src/productionQueue.js')
    const { updateLlmStrategicAI } = await import('/src/ai/llmStrategicController.js')
    const gs = window.gameState
    const controller = window.gameInstance.productionController
    for (const party of gs.partyStates || []) party.llmControlled = false
    window.__regression.building('constructionYard',window.__regression.human,24,24)
    controller.syncTechTreeWithBuildings()
    controller.activateTab('buildings')
    controller.updateBuildingButtonStates()
    gs.gamePaused = false
    gs.playerPowerSupply = -50
    gs.playerTotalPowerProduction = 100
    gs.playerPowerConsumption = 150
    gs.money = 5000
    window.__ownPilotQueue = productionQueue
    updateLlmStrategicAI([],[],[],gs.mapGrid,gs,120000)
  })
  await expect.poll(() => page.evaluate(() => window.__ownPilotQueue.buildingItems.map(item => item.type))).toEqual(['powerPlant'])
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('#modelUsageStatisticsSection > summary').click()
  await expect(page.locator('#modelUsageStatisticsRows')).toContainText('player1: in 74 · out 0')
  await page.evaluate(async() => {
    const { resetModelUsageStatistics } = await import('/src/ai/modelUsageStatistics.js')
    resetModelUsageStatistics(window.gameState)
  })
  await expect(page.locator('#modelUsageStatisticsRows')).toContainText('No reported model requests in this session.')
  await expect(page.locator('#modelUsageStatisticsRows')).toContainText('player1: in 74 · out 0')
})

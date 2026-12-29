import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99943] Pack narrator selection and four-owner neutral check preserve independent scopes', async({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch
    const id = 'LoyalAI/Pack-of-Pups-PTQ1_S'
    window.pupsAvailable = true
    window.jevAvailable = true
    window.modelCalls = []
    window.fetch = async(url, options) => {
      const target = String(url)
      if (!target.startsWith('http://127.0.0.1:8027/')) return original(url, options)
      const authorized = options?.headers?.Authorization === 'Bearer ' + 'c'.repeat(64)
      const body = options.body ? JSON.parse(options.body) : null
      if (!authorized) return new Response('', { status: 401 })
      if (target.endsWith('/health')) return Response.json({ status: 'ok', models: {
        qwen: { id: 'Qwen fixture', available: false, capabilities: ['economy', 'commentary'] },
        jev: { id: 'JEV fixture', available: window.jevAvailable, capabilities: ['economy'] },
        pups: { id, available: window.pupsAvailable, capabilities: ['economy', 'commentary'] }
      } })
      window.modelCalls.push({ target, body })
      if (target.endsWith('/economy') && body.model === 'jev') return Response.json({ choice: 'review power supply', model: 'JEV fixture' })
      if (target.endsWith('/commentary') && body.model === 'pups') return Response.json({ topic: 'credits', text: 'not rendered', model: id })
      return new Response('', { status: 503 })
    }
  })
  // Normal game UI is used only to host the isolated synthetic test. It stays
  // paused; the test never reads live opponents or changes gameplay queues.
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('[data-llm-settings-section="local-commentary"] > summary').click()
  await page.locator('#llmCommentarySource').selectOption('local')
  await page.locator('#localCommentaryProvider').selectOption('cfb-gateway')
  await page.locator('#localCommentaryKey').fill('c'.repeat(64))
  await page.locator('#localCommentaryDiscover').click()
  await expect(page.locator('#localCommentaryModels option')).toHaveCount(1)
  await expect(page.locator('#localCommentaryModels option')).toHaveAttribute('value', 'pups')
  await page.locator('#localCommentaryModel').fill('pups')
  await page.locator('#localCommentaryTest').click()
  await expect(page.locator('#localCommentaryStatus')).toContainText('Model test passed')
  await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
  await page.locator('#jevEndpointProvider').selectOption('cfb-gateway')
  await page.locator('#jevEndpointDiscover').click()
  await expect(page.locator('#jevEndpointModels option')).toHaveCount(1)
  await expect(page.locator('#jevEndpointModels option')).toHaveAttribute('value', 'jev')
  await page.locator('[data-llm-settings-section="four-party-model-check"] > summary').click()
  const before = await page.evaluate(async() => {
    const { productionQueue } = await import('/src/productionQueue.js')
    window.modelCalls = []
    return { credits: window.gameState.money, queued: productionQueue.buildingItems.map(item => item.type) }
  })
  await page.locator('#fourPartyModelCheck').click()
  await expect(page.locator('#fourPartyModelStatus')).toContainText('All four synthetic ordinary contexts completed')
  await expect(page.locator('#fourPartyModelResults p')).toHaveCount(4)
  await expect(page.locator('#fourPartyModelResults')).toContainText('player1: JEV review power supply; Pack Your balance is 500 credits.')
  await expect(page.locator('#fourPartyModelResults')).toContainText('player4: JEV review power supply; Pack Your balance is 750 credits.')
  const actual = await page.evaluate(async() => {
    const { productionQueue } = await import('/src/productionQueue.js')
    return { credits: window.gameState.money, queued: productionQueue.buildingItems.map(item => item.type), calls: window.modelCalls }
  })
  expect({ credits: actual.credits, queued: actual.queued }).toEqual(before)
  expect(actual.calls).toHaveLength(8)
  for (const model of ['jev', 'pups']) {
    const calls = actual.calls.filter(call => call.body.model === model)
    expect(calls.map(call => call.body.state.credits)).toEqual([500, 1200, 2900, 750])
    expect(calls.every(call => !JSON.stringify(call.body.state).match(/"owner"|"player|"id"|"x"|"y"/))).toBe(true)
  }
  // An actually stopped Pack service is not called, and the synthetic run
  // does not silently substitute another model or alter game state.
  await page.evaluate(() => { window.pupsAvailable = false; window.modelCalls = [] })
  await page.locator('#fourPartyModelCheck').click()
  await expect(page.locator('#fourPartyModelStatus')).toContainText('Pack-of-Pups unavailable or unqualified')
  expect(await page.evaluate(() => window.modelCalls.length)).toBe(0)
  await page.locator('#localCommentaryDiscover').click()
  await expect(page.locator('#localCommentaryStatus')).toContainText('pups: LoyalAI/')
  await expect(page.locator('#localCommentaryModels option')).toHaveCount(0)
})

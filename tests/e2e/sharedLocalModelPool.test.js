import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99889] configures local models once and maps the shared pool into supported game roles', async({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch
    window.poolChecks = []
    window.fetch = async(url, options) => {
      const target = String(url)
      if (!target.startsWith('http://127.0.0.1:8027/')) return original(url, options)
      window.poolChecks.push({ target, method: options?.method || 'GET' })
      if (target.endsWith('/health')) return Response.json({ status: 'ok', models: {
        jev: { id: 'JEV fixture', available: true },
        qwen: { id: 'Qwen fixture', available: true },
        pups: { id: 'LoyalAI/Pack-of-Pups-PTQ1_S', available: true, capabilities: ['commentary'] }
      } })
      return new Response('', { status: 403 })
    }
  })
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
  await page.locator('#jevEndpointProvider').selectOption('cfb-gateway')
  await page.locator('#jevEndpointKey').fill('c'.repeat(64))
  await page.locator('#jevEndpointModel').fill('jev')
  await page.locator('#jevPoolDisplayName').fill('JEV fixture')
  await page.locator('#jevPoolAddButton').click()
  await page.locator('#jevEndpointModel').fill('qwen')
  await page.locator('#jevPoolDisplayName').fill('Qwen fixture')
  await page.locator('#jevPoolAddButton').click()
  await page.locator('#jevOwnPilotModel').selectOption('cfb-gateway:jev')
  await page.locator('[data-llm-settings-section="local-commentary"] > summary').click()
  await expect(page.locator('#localCommentaryPoolModel option[value="cfb-gateway:jev"]')).toHaveCount(0)
  await page.locator('#localCommentaryPoolModel').selectOption('cfb-gateway:qwen')
  await expect(page.locator('#localCommentaryBaseUrl')).toHaveValue('http://127.0.0.1:8027')
  await expect(page.locator('#localCommentaryModel')).toHaveValue('qwen')
  await page.locator('#settingsAiaModel').selectOption('cfb-gateway:qwen')
  await page.locator('[data-llm-settings-section="party-model-pool"] > summary').click()
  await expect(page.locator('#gameLocalModelPoolList')).toContainText('JEV fixture')
  await expect(page.locator('#gameLocalModelPoolList')).toContainText('Qwen fixture')
  await expect(page.locator('#gameLocalModelPoolList')).toContainText('Own-economy commentary')
  const initial = await page.evaluate(async() => {
    const { getJevSettings } = await import('/src/ai/jevSettings.js')
    const { getLlmSettings } = await import('/src/ai/llmSettings.js')
    const { configuredLocalCommentary } = await import('/src/ai/localEconomyModel.js')
    const { getAiaSettings } = await import('/src/aia/aiaSettings.js')
    const { resolveAiaModelConfig } = await import('/src/aia/aiaAdapter.js')
    const jev = getJevSettings()
    const llm = getLlmSettings()
    const aia = getAiaSettings()
    return { jev, llm, aia, narrator: configuredLocalCommentary(llm), assistant: resolveAiaModelConfig(aia) }
  })
  expect(initial.jev.pilotModelKey).toBe('cfb-gateway:jev')
  expect(initial.jev.ownEconomyPilotEnabled).toBe(false)
  expect(initial.llm.commentary.localPoolModelKey).toBe('cfb-gateway:qwen')
  expect(initial.narrator.model).toBe('qwen')
  expect(initial.aia.modelFromPool).toBe(true)
  expect(initial.assistant.model).toBe('qwen')
  expect(initial.llm.strategicModelPool.some(entry => entry.provider === 'cfb-gateway')).toBe(false)
  expect(JSON.stringify(initial)).not.toContain('c'.repeat(64))
  await page.locator('#gameLocalModelPoolList > div').filter({ hasText: 'Qwen fixture' }).getByRole('button', { name: 'Remove' }).click()
  await expect(page.locator('#localCommentaryPoolModel')).toHaveValue('')
  await expect(page.locator('#settingsAiaModel')).toHaveValue('')
  expect(await page.evaluate(() => window.poolChecks.every(check => check.method === 'GET'))).toBe(true)
})

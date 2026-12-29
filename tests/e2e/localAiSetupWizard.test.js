import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

async function openWizard(page) {
  await page.addInitScript(() => {
    const original = window.fetch
    window.wizardCalls = []
    window.fetch = async(url, options) => {
      if (!String(url).startsWith('http://127.0.0.1:8027/')) return original(url, options)
      window.wizardCalls.push({ url: String(url), method: options?.method || 'GET' })
      if (String(url).endsWith('/health')) return Response.json({ status: 'ok', models: {
        jev: { id: 'JEV fixture', available: true }, qwen: { id: 'Qwen fixture', available: true },
        pups: { id: 'LoyalAI/Pack-of-Pups-PTQ1_S', available: false, capabilities: ['commentary'] }
      } })
      if (String(url).endsWith('/economy')) return Response.json({ choice: 'review power supply', model: 'Qwen fixture' })
      return new Response('', { status: 403 })
    }
  })
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await expect(page.locator('#aiWizardPanel')).toBeHidden()
  await page.locator('#aiWizardOpen').click()
  await expect(page.locator('#aiWizardProgress')).toHaveText('Step 1 of 4: Connection')
  await expect(page.locator('#aiWizardStatus')).toBeHidden()
  await expect(page.locator('#aiWizardResult')).toBeHidden()
  await page.locator('#aiWizardNext').click()
  await expect(page.locator('#aiWizardStatus')).toContainText('session key first')
  await expect(page.locator('#aiWizardStatus')).toBeVisible()
  await page.locator('#aiWizardKey').fill('d'.repeat(64))
  await page.locator('#aiWizardNext').click()
  await expect(page.locator('#aiWizardProgress')).toHaveText('Step 2 of 4: Models')
  await expect(page.locator('#aiWizardModels')).toContainText('jev · reachable')
  await expect(page.locator('#aiWizardModels')).toContainText('pups · offline')
}

test('[E99888] wizard discovers, assigns and verifies local models before saving shared roles', async({ page }) => {
  await openWizard(page)
  await page.locator('#aiWizardModels label').filter({ hasText: 'jev · reachable' }).locator('input').check()
  await page.locator('#aiWizardModels label').filter({ hasText: 'qwen · reachable' }).locator('input').check()
  await page.locator('#aiWizardNext').click()
  await expect(page.locator('#aiWizardProgress')).toHaveText('Step 3 of 4: Roles')
  await expect(page.locator('#aiWizardRole-economy')).toHaveValue('staged:jev')
  await expect(page.locator('#aiWizardRole-commentary')).toHaveValue('staged:qwen')
  await expect(page.locator('#aiWizardRole-commentary option[value="staged:jev"]')).toHaveCount(0)
  await expect(page.locator('#aiWizardRole-draft option')).toHaveCount(1)
  await expect(page.locator('#aiWizardRole-draft option')).toHaveText('Keep current: Not configured (no compatible model)')
  await page.locator('#aiWizardNext').click()
  await expect(page.locator('#aiWizardProgress')).toHaveText('Step 4 of 4: Review')
  expect(await page.evaluate(async() => {
    const { getJevSettings } = await import('/src/ai/jevSettings.js')
    return getJevSettings().economicModelPool.length
  })).toBe(0)
  expect(await page.evaluate(() => window.wizardCalls.every(call => call.method === 'GET'))).toBe(true)
  await page.locator('#aiWizardTestModel').selectOption('staged:qwen')
  await page.locator('#aiWizardTest').click()
  await expect(page.locator('#aiWizardStatus')).toContainText('Model test passed')
  await page.locator('#aiWizardNext').click()
  await expect(page.locator('#aiWizardResult')).toContainText('Setup saved')
  await expect(page.locator('#aiWizardPanel')).toBeHidden()
  const settings = await page.evaluate(async() => {
    const { getJevSettings } = await import('/src/ai/jevSettings.js')
    const { getLlmSettings } = await import('/src/ai/llmSettings.js')
    const { getAiaSettings } = await import('/src/aia/aiaSettings.js')
    return { jev: getJevSettings(), llm: getLlmSettings(), aia: getAiaSettings() }
  })
  expect(settings.jev.pilotModelKey).toBe('cfb-gateway:jev')
  expect(settings.llm.commentary.localPoolModelKey).toBe('cfb-gateway:qwen')
  expect(settings.aia.modelKey).toBe('cfb-gateway:qwen')
  expect(settings.jev.ownEconomyPilotEnabled).toBe(false)
  expect(settings.llm.commentary.enabled).toBe(false)
  expect(settings.aia.enabled).toBe(false)
  expect(settings.llm.strategicModelPool).toEqual([])
  expect(JSON.stringify(settings)).not.toContain('d'.repeat(64))
})

test('[E99886] wizard configuration survives a real IndexedDB-backed browser reload without storing the gateway key', async({ page }) => {
  await openWizard(page)
  await page.locator('#aiWizardModels label').filter({ hasText: 'jev · reachable' }).locator('input').check()
  await page.locator('#aiWizardModels label').filter({ hasText: 'qwen · reachable' }).locator('input').check()
  await page.locator('#aiWizardNext').click()
  await page.locator('#aiWizardNext').click()
  await page.locator('#aiWizardNext').click()
  await expect(page.locator('#aiWizardResult')).toContainText('Setup saved')
  const keys = ['rts_jev_settings', 'rts_llm_settings', 'rts_aia_settings']
  const persisted = await page.evaluate(async keys => {
    const { verifyStoredItemPersisted } = await import('/src/storage/indexedDbStorage.js')
    return Promise.all(keys.map(verifyStoredItemPersisted))
  }, keys)
  expect(persisted).toEqual([true, true, true])
  await page.reload()
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 90000 })
  await expect.poll(() => page.evaluate(() => Boolean(window.gameState?.gameStarted))).toBe(true)
  const settings = await page.evaluate(async() => {
    const { getJevSettings } = await import('/src/ai/jevSettings.js')
    const { getLlmSettings } = await import('/src/ai/llmSettings.js')
    const { getAiaSettings } = await import('/src/aia/aiaSettings.js')
    const { hasGatewaySessionKey } = await import('/src/ai/localModelEndpoint.js')
    return { jev: getJevSettings(), llm: getLlmSettings(), aia: getAiaSettings(), keyHeld: hasGatewaySessionKey() }
  })
  expect(settings.jev.economicModelPool.map(entry => entry.model).sort()).toEqual(['jev', 'qwen'])
  expect(settings.jev.pilotModelKey).toBe('cfb-gateway:jev')
  expect(settings.llm.commentary.localPoolModelKey).toBe('cfb-gateway:qwen')
  expect(settings.aia.modelKey).toBe('cfb-gateway:qwen')
  expect(settings.keyHeld).toBe(false)
  expect(JSON.stringify(settings)).not.toContain('d'.repeat(64))
})

test('[E99885] optional private browser key storage survives reload and is deleted by Forget key', async({ page }) => {
  await openWizard(page)
  // The initial openWizard connection used memory-only mode. Return to the
  // connection step and explicitly opt in before continuing.
  await page.locator('#aiWizardBack').click()
  await expect(page.locator('#aiWizardRememberKey')).not.toBeChecked()
  await expect(page.locator('#aiWizardRememberHint')).toContainText('unencrypted')
  await page.locator('#aiWizardRememberKey').check()
  await page.locator('#aiWizardNext').click()
  await expect(page.locator('#aiWizardModels')).toContainText('qwen · reachable')
  await page.locator('#aiWizardModels label').filter({ hasText: 'qwen · reachable' }).locator('input').check()
  await page.locator('#aiWizardNext').click()
  await page.locator('#aiWizardNext').click()
  await page.locator('#aiWizardNext').click()
  await expect(page.locator('#aiWizardResult')).toContainText('Setup saved')
  await page.reload()
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 90000 })
  await expect.poll(() => page.evaluate(() => Boolean(window.gameState?.gameStarted))).toBe(true)
  const authStatus = () => page.evaluate(async() => {
    const { hasGatewaySessionKey, getGatewayKeyPersistence } = await import('/src/ai/localModelEndpoint.js')
    return { keyHeld: hasGatewaySessionKey(), ...getGatewayKeyPersistence() }
  })
  expect(await authStatus()).toEqual({ keyHeld: true, remember: true, failed: false })
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
  await page.locator('#jevEndpointProvider').selectOption('cfb-gateway')
  await expect(page.locator('#jevEndpointRememberKey')).toBeChecked()
  await page.locator('#jevEndpointRememberKey').uncheck()
  await expect.poll(async() => (await authStatus()).remember).toBe(false)
  expect((await authStatus()).keyHeld).toBe(true)
  await expect.poll(() => page.evaluate(async() => {
    const { readRememberedGatewayKey } = await import('/src/ai/gatewayKeyStorage.js')
    return Boolean(await readRememberedGatewayKey())
  })).toBe(false)
  await page.locator('#jevEndpointRememberKey').check()
  await page.locator('#jevEndpointForgetKey').click()
  await expect(page.locator('#jevEndpointStatus')).toContainText('Session key forgotten')
  await page.reload()
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 90000 })
  await expect.poll(() => page.evaluate(() => Boolean(window.gameState?.gameStarted))).toBe(true)
  expect(await authStatus()).toEqual({ keyHeld: false, remember: false, failed: false })
})

test('[E99887] compact phone wizard cancels without adding models or enabling game features', async({ page }) => {
  await page.setViewportSize({ width: 430, height: 932 })
  await openWizard(page)
  await page.locator('#aiWizardModels label').filter({ hasText: 'qwen · reachable' }).locator('input').check()
  await page.locator('#aiWizardNext').click()
  expect(await page.locator('#aiWizardPanel').evaluate(el => el.scrollWidth <= el.clientWidth + 3)).toBe(true)
  await page.locator('#aiWizardCancel').click()
  await expect(page.locator('#aiWizardResult')).toContainText('Setup cancelled')
  await expect(page.locator('details[data-llm-settings-section][open]')).toHaveCount(0)
  expect(await page.evaluate(async() => {
    const { getJevSettings } = await import('/src/ai/jevSettings.js')
    return getJevSettings().economicModelPool.length
  })).toBe(0)
  expect(await page.evaluate(() => window.wizardCalls.every(call => call.method === 'GET'))).toBe(true)
})

import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99940] exercises independent local text and typed-decision settings without granting party control', async({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch
    window.localAiRequests = []
    window.fetch = async(url, options) => {
      const target = String(url)
      if (!target.includes('127.0.0.1:8021') && !target.includes('127.0.0.1:8011')) return original(url, options)
      const body = options?.body ? JSON.parse(options.body) : null
      window.localAiRequests.push({ target, body, credentials: options?.credentials, redirect: options?.redirect })
      if (target.endsWith('/decide/info')) return Response.json({ temperatures: { choice: 1 } })
      if (target.endsWith('/decide')) {
        const choice = body.options[0]
        return Response.json({ choice, choice_index: 0, probabilities: body.options.map((_, i) => i ? 0 : 1), options: body.options })
      }
      if (target.endsWith('/models')) return Response.json({ data: [{ id: 'Qwen-local-test' }] })
      if (target.endsWith('/chat/completions')) return Response.json({ choices: [{ message: { content: body.messages.some(m => m.content.includes('Choose exactly one label')) ? 'power' : 'READY' } }] })
      return new Response('', { status: 403 })
    }
  })
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  const sections = page.locator('details[data-llm-settings-section]')
  expect(await sections.count()).toBeGreaterThanOrEqual(8)
  await expect(page.locator('details[data-llm-settings-section][open]')).toHaveCount(0)
  await page.locator('[data-llm-settings-section="local-economy"] > summary').press('Enter')
  await expect(page.locator('[data-llm-settings-section="local-economy"]')).toHaveAttribute('open', '')
  // JEV's API is structured choice, not a chat completion.
  await page.locator('#jevEndpointProvider').selectOption('jev-decision')
  await page.locator('#jevEndpointBaseUrl').fill('http://127.0.0.1:8021')
  await page.locator('#jevEndpointDiscover').click()
  await expect(page.locator('#jevEndpointStatus')).toContainText('does not enumerate model IDs')
  await page.locator('#jevEndpointTest').click()
  await expect(page.locator('#jevEndpointStatus')).toContainText('Model test passed')
  await page.locator('#jevEndpointModel').fill('JEV-test-identity')
  await page.locator('#jevPoolAddButton').click()
  await expect(page.locator('#jevPoolList')).toContainText('JEV-test-identity')
  await page.locator('#jevEndpointPreview').click()
  await expect(page.locator('#jevEndpointStatus')).toContainText('No orders issued')
  // An independent local commentary provider is not added to the strategic pool.
  await page.locator('[data-llm-settings-section="local-commentary"] > summary').click()
  await expect(page.locator('[data-llm-settings-section="local-economy"]')).toHaveAttribute('open', '')
  await page.locator('#llmCommentarySource').selectOption('local')
  await page.locator('#localCommentaryProvider').selectOption('openai-compatible')
  await page.locator('#localCommentaryBaseUrl').fill('http://127.0.0.1:8011')
  await page.locator('#localCommentaryDiscover').click()
  await expect(page.locator('#localCommentaryStatus')).toContainText('Discovered 1 model')
  await page.locator('#localCommentaryModel').fill('Qwen-local-test')
  await page.locator('#localCommentaryTest').click()
  await expect(page.locator('#localCommentaryStatus')).toContainText('Model test passed')
  const settings = await page.evaluate(async() => {
    const { getLlmSettings } = await import('/src/ai/llmSettings.js')
    const { getJevSettings } = await import('/src/ai/jevSettings.js')
    return { llm: getLlmSettings(), jev: getJevSettings(), calls: window.localAiRequests }
  })
  expect(settings.llm.commentary.source).toBe('local')
  expect(settings.llm.commentary.localEndpoint.model).toBe('Qwen-local-test')
  expect(settings.llm.strategicModelPool.some(entry => entry.model === 'Qwen-local-test')).toBe(false)
  expect(settings.jev.endpoint.provider).toBe('jev-decision')
  expect(settings.calls.every(call => call.credentials === 'omit' && call.redirect === 'error')).toBe(true)
  expect(settings.calls.some(call => call.target.endsWith('/decide') && call.body?.kind === 'choice')).toBe(true)
  // Browser denial is reported instead of falling back to another provider.
  await page.locator('#localCommentaryProvider').selectOption('ollama')
  await page.locator('#localCommentaryBaseUrl').fill('http://127.0.0.1:8011')
  await page.locator('#localCommentaryDiscover').click()
  await expect(page.locator('#localCommentaryStatus')).toContainText('HTTP 403')
})

test('[E99941] gateway roles are independent and accordions reopen collapsed on narrow mobile layout', async({ page }) => {
  await page.setViewportSize({ width: 430, height: 932 })
  await page.addInitScript(() => {
    const original = window.fetch
    window.gatewayPaths = []
    window.fetch = async(url, options) => {
      const target = String(url)
      if (!target.startsWith('http://127.0.0.1:8027/')) return original(url, options)
      const authorized = options?.headers?.Authorization === 'Bearer ' + 'c'.repeat(64)
      const body = options.body ? JSON.parse(options.body) : null
      window.gatewayPaths.push({ target, authorized, body })
      if (!authorized) return new Response('', { status: 401 })
      if (target.endsWith('/health')) return Response.json({ status: 'ok', models: {
        qwen: { id: 'Qwen fixture', available: true }, jev: { id: 'JEV fixture', available: false }
      } })
      if (target.endsWith('/economy')) return Response.json({ choice: 'review power supply', model: 'Qwen fixture' })
      if (target.endsWith('/commentary')) return Response.json({ topic: 'power', text: 'unused', model: 'Qwen fixture' })
      return new Response('', { status: 404 })
    }
  })
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await expect(page.locator('details[data-llm-settings-section][open]')).toHaveCount(0)
  const economy = page.locator('[data-llm-settings-section="local-economy"]')
  const commentary = page.locator('[data-llm-settings-section="local-commentary"]')
  await economy.locator('summary').click()
  await page.locator('#jevEndpointProvider').selectOption('cfb-gateway')
  await page.locator('#jevEndpointKey').fill('c'.repeat(64))
  await page.locator('#jevEndpointDiscover').click()
  await expect(page.locator('#jevEndpointStatus')).toContainText('qwen: Qwen fixture · available')
  await expect(page.locator('#jevEndpointStatus')).toContainText('jev: JEV fixture · offline')
  await page.locator('#jevEndpointModel').fill('qwen')
  await page.locator('#jevEndpointTest').click()
  await expect(page.locator('#jevEndpointStatus')).toContainText('Model test passed')
  await page.locator('#jevEndpointPreview').click()
  await expect(page.locator('#jevEndpointStatus')).toContainText('review power supply. No orders issued.')
  await commentary.locator('summary').click()
  await page.locator('#llmCommentarySource').selectOption('local')
  await page.locator('#localCommentaryProvider').selectOption('cfb-gateway')
  await page.locator('#localCommentaryDiscover').click()
  await expect(page.locator('#localCommentaryModels option')).toHaveCount(1)
  await page.locator('#localCommentaryModel').fill('qwen')
  await page.locator('#localCommentaryTest').click()
  await expect(page.locator('#localCommentaryStatus')).toContainText('Model test passed')
  expect(await economy.getAttribute('open')).not.toBeNull()
  expect(await commentary.getAttribute('open')).not.toBeNull()
  // Verify disclosure cards fit the settings panel's width at phone size.
  const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('details[data-llm-settings-section][open]')).some(el => el.scrollWidth > el.clientWidth + 3))
  expect(overflow).toBe(false)
  const saved = await page.evaluate(async() => {
    const { getLlmSettings } = await import('/src/ai/llmSettings.js')
    const { getJevSettings } = await import('/src/ai/jevSettings.js')
    return { settings: JSON.stringify([getLlmSettings(), getJevSettings()]), paths: window.gatewayPaths }
  })
  expect(saved.settings).not.toContain('c'.repeat(64))
  expect(saved.paths.every(call => call.authorized)).toBe(true)
  expect(saved.paths.some(call => call.target.endsWith('/commentary') && call.body.model === 'qwen')).toBe(true)
  await page.locator('#localCommentaryForgetKey').click()
  await page.locator('#localCommentaryDiscover').click()
  await expect(page.locator('#localCommentaryStatus')).toContainText('session key first')
  await page.locator('#configModalCloseBtn').click()
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await expect(page.locator('details[data-llm-settings-section][open]')).toHaveCount(0)
})

test('[E99942] opt-in ordinary own-economy pilot uses existing power-plant queue without arbitrary actions', async({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch
    window.ordinaryChoices = []
    window.fetch = async(url, options) => {
      if (!String(url).endsWith('127.0.0.1:8021/v1/decide')) return original(url, options)
      const body = JSON.parse(options.body)
      window.ordinaryChoices.push(body)
      const choice = 'review power supply'
      const index = body.options.indexOf(choice)
      return Response.json({ options: body.options, probabilities: body.options.map((_, i) => i === index ? 1 : 0), choice, choice_index: index })
    }
  })
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
  await expect(page.locator('#jevOwnEconomyPilot')).not.toBeChecked()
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
    window.__regression.building('constructionYard', window.__regression.human, 24, 24)
    // Synthetic own ordinary consumption; existing production UI is authoritative.
    controller.syncTechTreeWithBuildings()
    controller.activateTab('buildings')
    controller.updateBuildingButtonStates()
    // Freeze the game-loop itself, only exercising one explicit ordinary tick.
    gs.gamePaused = false
    gs.playerPowerSupply = -50
    gs.playerTotalPowerProduction = 100
    gs.playerPowerConsumption = 150
    gs.money = 5000
    window.__ownPilotQueue = productionQueue
    updateLlmStrategicAI([], [], [], gs.mapGrid, gs, 120000)
  })
  await expect.poll(() => page.evaluate(() => window.ordinaryChoices.length)).toBe(1)
  await expect.poll(() => page.evaluate(() => window.__ownPilotQueue.buildingItems.map(item => item.type))).toEqual(['powerPlant'])
  expect(await page.evaluate(() => JSON.parse(window.ordinaryChoices[0].state))).toMatchObject({ generatedPower: 100, consumedPower: 150 })
  expect(await page.evaluate(() => window.ordinaryChoices[0].options)).toContain('review power supply')
  expect(await page.evaluate(() => window.ordinaryChoices[0].options)).toContain('no change')
})

test('[E99944] fixed loopback gateway check reports browser permission without bypass or extra request', async({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch
    window.lnaCalls = []
    window.lnaPermission = 'denied'
    Object.defineProperty(navigator, 'permissions', { value: { query: async descriptor => {
      if (!['loopback-network', 'local-network-access'].includes(descriptor.name)) throw new TypeError('unexpected descriptor')
      if (window.lnaPermission === 'unsupported') throw new TypeError('unsupported descriptor')
      return { state: window.lnaPermission }
    } } })
    window.fetch = async(url, options) => {
      if (!String(url).startsWith('http://127.0.0.1:8027/')) return original(url, options)
      window.lnaCalls.push({ target: String(url), addressSpace: options.targetAddressSpace })
      throw new TypeError('network request failed')
    }
  })
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
  await page.locator('#jevEndpointProvider').selectOption('cfb-gateway')
  await page.locator('#jevEndpointKey').fill('c'.repeat(64))
  const status = page.locator('#jevEndpointStatus')
  for (const [permission, label] of [['denied', 'local-network access denied'], ['prompt', 'is ask/prompt'],
    ['unsupported', 'permission state is unknown'], ['granted', 'does not establish gateway reachability']]) {
    await page.evaluate(value => { window.lnaPermission = value }, permission)
    await page.locator('#jevEndpointDiscover').click()
    await expect(status).toContainText(label)
    await expect(status).toContainText('No proxy or cloud fallback')
  }
  expect(await page.evaluate(() => window.lnaCalls)).toEqual(Array(4).fill({
    target: 'http://127.0.0.1:8027/health', addressSpace: 'loopback'
  }))
})

test('[E99998] reports local model reachability automatically after valid edits and ignores stale results', async({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch
    window.autoModelCalls = []
    window.delayNextModelCheck = false
    window.releaseModelCheck = null
    window.fetch = async(url, options) => {
      if (!String(url).startsWith('http://127.0.0.1:8027/')) return original(url, options)
      window.autoModelCalls.push({ path: new URL(url).pathname, hasBody: Boolean(options.body) })
      if (options.headers.Authorization !== 'Bearer ' + 'c'.repeat(64)) return new Response('', { status: 401 })
      if (window.delayNextModelCheck) {
        window.delayNextModelCheck = false
        await new Promise(resolve => { window.releaseModelCheck = resolve })
      }
      return Response.json({ status: 'ok', models: { qwen: { id: 'Qwen fixture', available: true }, jev: { id: 'JEV fixture', available: false } } })
    }
  })
  await page.addInitScript(() => localStorage.setItem('cfb-story-intro-v1', 'seen'))
  await page.goto('/?seed=521&size=64&players=1&tutorial=0')
  await expect(page.locator('#loadingScreen')).toHaveClass(/loading-screen--hidden/, { timeout: 90000 })
  await expect.poll(() => page.evaluate(() => Boolean(window.gameState?.gameStarted))).toBe(true)
  await page.locator('#helpBtn').click()
  await page.locator('[data-config-tab="runtime"]').click()
  await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
  await expect.poll(() => page.evaluate(() => window.autoModelCalls.length)).toBe(0)
  await page.locator('#jevEndpointProvider').selectOption('cfb-gateway')
  await page.locator('#jevEndpointModel').fill('qwen')
  await page.locator('#jevEndpointKey').fill('c'.repeat(63))
  await expect(page.locator('#jevEndpointStatus')).toContainText('64-character')
  expect(await page.evaluate(() => window.autoModelCalls.length)).toBe(0)
  await page.locator('#jevEndpointKey').fill('c'.repeat(64))
  await expect(page.locator('#jevEndpointStatus')).toContainText('Model reachable')
  await page.evaluate(() => { window.delayNextModelCheck = true })
  await page.locator('#jevEndpointModel').fill('unknown')
  await expect.poll(() => page.evaluate(() => typeof window.releaseModelCheck)).toBe('function')
  await page.locator('#jevEndpointModel').fill('jev')
  await expect(page.locator('#jevEndpointStatus')).toContainText('Model offline')
  await page.evaluate(async() => { window.releaseModelCheck(); await new Promise(resolve => setTimeout(resolve, 50)) })
  await expect(page.locator('#jevEndpointStatus')).toContainText('Model offline')
  await page.locator('#jevEndpointForgetKey').click()
  await expect(page.locator('#jevEndpointStatus')).toContainText('Session key forgotten')
  expect(await page.evaluate(() => window.autoModelCalls.every(call => call.path === '/health' && !call.hasBody))).toBe(true)
})

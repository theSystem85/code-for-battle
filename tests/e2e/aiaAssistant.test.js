// AIA player-assistant E2E coverage (FEAT-13b637dcecd34cd18c1e5dcdd363d411, specs/aia-player-assistant.md).
//
// Real-browser coverage of the lock/unlock lifecycle, bounded model traffic,
// local-only commentary composition, overlay minimize/close/reopen, explicit
// click-only actions with revalidation, TTS gating and reload persistence.
//
// Everything is a local fixture: the "model" is a Playwright route that fulfils
// the fixed private gateway endpoint with a canned finite-review
// turn. No real user data, no external network, no credentials. Only neutral
// ordinary management facts are exercised — never combat or targeting.
import { test, expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

// Isolated fixture settings. The JEV pool only configures the local display
// pool that AIA reads read-only; AIA keeps its own dedicated `rts_aia_settings`
// store and never touches the legacy LLM/JEV configuration.
const SYNTHETIC_AIA_SETTINGS = {
  enabled: true,
  modelKey: 'cfb-gateway:qwen',
  ttsEnabled: true,
  pollIntervalSeconds: 30,
  maxRequestsPerMinute: 2,
  minimized: false,
  hidden: false
}

const SYNTHETIC_JEV_SETTINGS = {
  endpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434' },
  economicModelPool: [{
    key: 'ollama:qwen2.5:3b',
    provider: 'ollama',
    model: 'qwen2.5:3b',
    displayName: 'Qwen2.5 3B Local (fixture)'
  }]
}

// Same local pool, but with the shared validated-draft model explicitly
// selected, so the AIA economy draft entry has a configured provider.
const DRAFT_JEV_SETTINGS = {
  ...SYNTHETIC_JEV_SETTINGS,
  draftModelKey: 'ollama:qwen2.5:3b'
}

const SYNTHETIC_LLM_SETTINGS = {
  strategic: { enabled: false, tickSeconds: 60, provider: 'openai', verbosity: 'minimal', maxActions: 50 },
  commentary: { enabled: false, provider: 'openai', promptOverride: '', ttsEnabled: true, voiceName: '' },
  providers: {
    openai: { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: '', riskAccepted: false },
    ollama: { apiKey: '', baseUrl: 'http://localhost:11434', model: 'llama3.2:3b', riskAccepted: false }
  },
  strategicModelPool: []
}

// A finite-catalog model turn: topics and actions must be known ids, anything
// else is rejected by the adapter's validation.
const MODEL_TURN = {
  topics: ['economy', 'power'],
  actions: ['queue-ore-refinery'],
  emphasis: 'neutral'
}

const aiaStatus = page => page.locator('[data-testid="aia-status"]')

async function setupAiaFixture(page, {
  aiaSettings = SYNTHETIC_AIA_SETTINGS,
  modelTurn = MODEL_TURN,
  fulfillModel = true,
  jevSettings = SYNTHETIC_JEV_SETTINGS
} = {}) {
  const modelRequests = []
  page.__aiaModelRequests = modelRequests
  page.__aiaPageErrors = []
  page.on('pageerror', err => page.__aiaPageErrors.push(String(err)))

  // The actual protected browser endpoint is fixture-only. Intercept fetch in
  // the page (no network, no browser-policy bypass against real services).
  await page.exposeFunction('recordAiaFixtureRequest', request => modelRequests.push(request))
  await page.addInitScript(({ modelTurn, fulfillModel }) => {
    const original = window.fetch
    window.fetch = async(url, options) => {
      const target = String(url)
      if (target !== 'http://127.0.0.1:8027/v1/cfb/economy') return original(url, options)
      await window.recordAiaFixtureRequest({ url: target, method: options?.method, postData: options?.body })
      if (!fulfillModel) return new Response('', { status: 503 })
      return Response.json({ choice: modelTurn.actions?.includes('queue-ore-refinery') ? 'review ore income' : 'no change', model: 'Qwen fixture' })
    }
  }, { modelTurn, fulfillModel })

  await page.addInitScript(settings => {
    const tutorialOff = JSON.stringify({ showTutorial: false, speechEnabled: false })
    localStorage.setItem('tutorial-settings', tutorialOff)
    localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    localStorage.setItem('rts_tutorial_settings', tutorialOff)
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    if (!sessionStorage.getItem('aia-fixture-seeded')) localStorage.setItem('rts_aia_settings', JSON.stringify(settings.aiaSettings))
    sessionStorage.setItem('aia-fixture-seeded', '1')
    localStorage.setItem('rts_jev_settings', JSON.stringify(settings.jevSettings))
    localStorage.setItem('rts_llm_settings', JSON.stringify(settings.llmSettings))
    // Keep the master volume non-zero so the TTS path is only gated by the
    // intentional headless/automation mute (asserted by the tests below).
    localStorage.setItem('rts-game-master-volume', '0.8')
    // Mock the browser speech engine so tests can observe (or rule out)
    // narration without any real audio output.
    window.__aiaUtterances = []
    window.__aiaCancelCount = 0
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speaking: false,
        pending: false,
        onvoiceschanged: null,
        speak(utterance) {
          window.__aiaUtterances.push({ text: utterance?.text || '', lang: utterance?.lang || '', volume: utterance?.volume ?? null })
        },
        cancel() { window.__aiaCancelCount += 1 },
        getVoices() {
          return [{ name: 'Fixture Local English', lang: 'en-US', localService: true, default: true }]
        }
      }
    })
  }, { aiaSettings, jevSettings, llmSettings: SYNTHETIC_LLM_SETTINGS })

  await page.goto('/?seed=23&size=64&players=1&tutorial=0')
  await waitForLoadingScreenHidden(page)
  await page.waitForFunction(() => Boolean(
    window.gameState?.gameStarted && window.cheatSystem && window.gameInstance?.units
  ), null, { timeout: 30000 })
  await page.evaluate(async() => {
    const { setGatewaySessionKey } = await import('/src/ai/localModelEndpoint.js')
    setGatewaySessionKey('a'.repeat(64))
    document.querySelector('[data-tutorial-action="skip"]')?.click()
    document.getElementById('benchmarkModalCloseBtn')?.click()
    document.getElementById('benchmarkModalCloseFooterBtn')?.click()
  })
}

/** Synthetic ordinary building setup via the real building placement API. */
async function buildOwnAiCenter(page) {
  return page.evaluate(async() => {
    const { createBuilding, placeBuilding, updatePowerSupply } = await import('/src/buildings.js')
    const gs = window.gameState
    const human = gs.humanPlayer || 'player1'
    gs.money = 50000
    function addOrdinary(type) {
      for (let y = 2; y < gs.mapGrid.length - 4; y++) {
        for (let x = 2; x < gs.mapGrid[y].length - 4; x++) {
          const footprint = gs.mapGrid.slice(y, y + 3).flatMap(row => row.slice(x, x + 3))
          if (footprint.length !== 9 || footprint.some(tile => !tile || tile.type !== 'land' || tile.building || tile.noBuild)) continue
          const building = createBuilding(type, x, y)
          building.owner = human
          building.constructionFinished = true
          placeBuilding(building, gs.mapGrid, gs.occupancyMap)
          gs.buildings.push(building)
          return building
        }
      }
      throw new Error('No empty ordinary fixture footprint')
    }
    addOrdinary('powerPlant')
    addOrdinary('powerPlant')
    const center = addOrdinary('aiCenter')
    updatePowerSupply(gs.buildings, gs)
    window.gameInstance.productionController.syncTechTreeWithBuildings()
    window.gameInstance.productionController.updateBuildingButtonStates()
    return { x: center.x, y: center.y, human }
  })
}

async function waitForAiaStatus(page, status, timeout = 20000) {
  await page.waitForFunction(expected => {
    const el = document.querySelector('[data-testid="aia-status"]')
    return el?.dataset?.aiaStatus === expected
  }, status, { timeout })
}

test.describe('AIA player assistant', () => {
  test('[E00500] stays locked without an AI Center and sends no model traffic', async({ page }) => {
    await setupAiaFixture(page)

    const overlay = page.locator('[data-testid="aia-overlay"]')
    await expect(overlay).toBeVisible()
    await waitForAiaStatus(page, 'locked')
    await expect(aiaStatus(page)).toContainText('Locked')
    await expect(aiaStatus(page)).toContainText('AI Center')
    // The locked state must explain itself and never offer actions.
    await expect(page.locator('[data-testid="aia-suggestions"] button')).toHaveCount(0)
    await expect(page.locator('[data-testid="aia-ask-now"]')).toBeDisabled()

    // Let the simulation run a while: locked AIA must never contact a model.
    await page.waitForTimeout(4000)
    expect(page.__aiaModelRequests).toHaveLength(0)
    expect(page.__aiaPageErrors).toEqual([])
  })

  test('[E00501] unlocks on a powered AI Center, sends one bounded aggregate-only request and composes local commentary', async({ page }) => {
    await setupAiaFixture(page)
    await waitForAiaStatus(page, 'locked')

    await buildOwnAiCenter(page)

    // Unlock evaluation runs on simulation time; the first bounded request
    // fires right after the transition, then the mocked local model answers.
    await waitForAiaStatus(page, 'ready')
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="aia-history"] .aia-overlay__entry').length > 0,
      null, { timeout: 20000 })

    // Exactly one request, to the already-configured local endpoint only.
    await expect.poll(() => page.__aiaModelRequests.length, { timeout: 10000 }).toBe(1)
    const request = page.__aiaModelRequests[0]
    expect(request.url).toBe('http://127.0.0.1:8027/v1/cfb/economy')
    expect(request.method).toBe('POST')

    // The payload carries only sanitized aggregate facts: no entity ids, no
    // coordinates, no opponent state.
    const body = JSON.parse(request.postData)
    expect(body.model).toBe('qwen')
    expect(body).not.toHaveProperty('messages')
    expect(body.options).toContain('review ore income')
    const serialized = JSON.stringify(body.state)
    expect(body.state.credits).toEqual(expect.any(Number))
    expect(serialized).not.toContain('"x"')
    expect(serialized).not.toContain('"y"')
    expect(serialized).not.toContain('"id"')
    expect(serialized).not.toContain('player2')
    expect(serialized).not.toContain('weapon')
    expect(serialized).not.toContain('target')

    // Commentary is composed locally from verified facts and offers only the
    // finite suggested action as a real button.
    const latest = page.locator('[data-testid="aia-latest-comment"]')
    await expect(latest).toBeVisible()
    const text = (await latest.textContent()) || ''
    expect(text.length).toBeGreaterThan(10)
    expect(text).toMatch(/\$|power|Power|ore|Ore|queue|Queue|economy|Economy/)
    await expect(page.locator('[data-testid="aia-action-queue-ore-refinery"]')).toBeVisible()

    // TTS: the automation mute gate is honoured — no utterance is ever queued
    // under headless/webdriver automation (the positive path is unit-tested).
    expect(await page.evaluate(() => window.__aiaUtterances)).toHaveLength(0)
    expect(page.__aiaPageErrors).toEqual([])

    // The manual "Ask AIA now" trigger bypasses only the polling interval and
    // still respects the requests-per-minute rate limit.
    await page.locator('[data-testid="aia-ask-now"]').click()
    await expect.poll(() => page.__aiaModelRequests.length, { timeout: 10000 }).toBe(2)
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="aia-history"] .aia-overlay__entry').length > 1,
      null, { timeout: 20000 })
    // A third request inside the same minute exceeds the fixture rate limit.
    await page.locator('[data-testid="aia-ask-now"]').click()
    await page.waitForTimeout(2500)
    expect(page.__aiaModelRequests.length).toBeLessThanOrEqual(2)
  })

  test('[E00502] re-locks when the AI Center is destroyed and sends no further requests', async({ page }) => {
    await setupAiaFixture(page)
    await waitForAiaStatus(page, 'locked')
    await buildOwnAiCenter(page)
    await waitForAiaStatus(page, 'ready')
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="aia-history"] .aia-overlay__entry').length > 0,
      null, { timeout: 20000 })
    expect(page.__aiaModelRequests).toHaveLength(1)

    // Simulate the center becoming unavailable without exercising combat.
    await page.evaluate(() => {
      const gs = window.gameState
      const center = gs.buildings.find(b => b.type === 'aiCenter' && b.owner === (gs.humanPlayer || 'player1'))
      center.health = 0
    })

    await waitForAiaStatus(page, 'locked')
    await expect(aiaStatus(page)).toContainText(/destroyed|AI Center/)
    // Give the controller several evaluation windows: still zero new requests.
    await page.waitForTimeout(4000)
    expect(page.__aiaModelRequests).toHaveLength(1)
    expect(page.__aiaPageErrors).toEqual([])
  })

  test('[E00503] re-locks on power disconnection and re-unlocks when power returns', async({ page }) => {
    await setupAiaFixture(page)
    await waitForAiaStatus(page, 'locked')
    await buildOwnAiCenter(page)
    await waitForAiaStatus(page, 'ready')
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="aia-history"] .aia-overlay__entry').length > 0,
      null, { timeout: 20000 })

    // Deliberately disconnect the center from the grid.
    await page.evaluate(() => {
      const gs = window.gameState
      const center = gs.buildings.find(b => b.type === 'aiCenter' && b.owner === (gs.humanPlayer || 'player1'))
      center.powerDisconnected = true
    })
    await waitForAiaStatus(page, 'locked')
    await expect(aiaStatus(page)).toContainText('disconnected')
    expect(page.__aiaModelRequests).toHaveLength(1)

    // Restore power: AIA becomes ready again without spamming a new request
    // (the bounded polling interval still applies).
    await page.evaluate(() => {
      const gs = window.gameState
      const center = gs.buildings.find(b => b.type === 'aiCenter' && b.owner === (gs.humanPlayer || 'player1'))
      center.powerDisconnected = false
    })
    await waitForAiaStatus(page, 'ready')
    await page.waitForTimeout(2500)
    expect(page.__aiaModelRequests).toHaveLength(1)
    expect(page.__aiaPageErrors).toEqual([])
  })

  test('[E00504] overlay minimize/close/reopen works and actions only run on an explicit, revalidated click', async({ page }) => {
    await setupAiaFixture(page)
    await waitForAiaStatus(page, 'locked')

    const overlay = page.locator('[data-testid="aia-overlay"]')
    const chip = page.locator('[data-testid="aia-overlay-chip"]')

    // Minimize collapses the panel; the compact header expands it again.
    await page.locator('[data-testid="aia-minimize"]').click()
    await expect(overlay).toHaveClass(/aia-overlay--minimized/)
    await expect(page.locator('[data-testid="aia-minimize"]')).toHaveAttribute('aria-expanded', 'false')
    await overlay.locator('.aia-overlay__header').click()
    await expect(overlay).not.toHaveClass(/aia-overlay--minimized/)

    // Close hides the panel completely and shows the reopen chip.
    await page.locator('[data-testid="aia-close"]').click()
    await expect(overlay).toHaveClass(/aia-overlay--hidden/)
    await expect(chip).toBeVisible()
    await chip.click()
    await expect(overlay).not.toHaveClass(/aia-overlay--hidden/)
    await expect(chip).toBeHidden()

    // Unlock so a suggestion exists, then exercise click-only revalidation.
    await buildOwnAiCenter(page)
    await waitForAiaStatus(page, 'ready')
    const suggestion = page.locator('[data-testid="aia-action-queue-ore-refinery"]')
    await expect(suggestion).toBeVisible({ timeout: 20000 })

    // Nothing is queued before the player clicks anything.
    const queuedBefore = await page.evaluate(async() => {
      const { productionQueue } = await import('/src/productionQueue.js')
      return productionQueue.buildingItems.filter(item => item.type === 'oreRefinery').length
    })
    expect(queuedBefore).toBe(0)

    // Explicit click on a valid action queues through the existing handler.
    await suggestion.click()
    await expect.poll(async() => page.evaluate(async() => {
      const { productionQueue } = await import('/src/productionQueue.js')
      return productionQueue.buildingItems.filter(item => item.type === 'oreRefinery').length
    }), { timeout: 10000 }).toBe(1)

    // The same click without funds must be refused with a visible reason and
    // must not queue anything.
    await page.evaluate(() => { window.gameState.money = 0 })
    await suggestion.click()
    await expect(aiaStatus(page)).toContainText('Not enough funds')
    const queuedAfter = await page.evaluate(async() => {
      const { productionQueue } = await import('/src/productionQueue.js')
      return productionQueue.buildingItems.filter(item => item.type === 'oreRefinery').length
    })
    expect(queuedAfter).toBe(1)
    expect(page.__aiaPageErrors).toEqual([])
  })

  test('[E00505] disabling AIA hides the overlay and the choice survives a reload', async({ page }) => {
    await setupAiaFixture(page)
    await waitForAiaStatus(page, 'locked')

    // Disable through the real settings UI (Settings → AIA section).
    await page.locator('#helpBtn').click()
    await page.locator('[data-config-tab="runtime"]').click()
    await expect(page.locator('#settingsAiaSection')).toBeVisible()
    await page.locator('#settingsAiaEnabled').uncheck()
    await page.keyboard.press('Escape')

    await expect(page.locator('[data-testid="aia-overlay"]')).toBeHidden()
    await expect(page.locator('[data-testid="aia-overlay-chip"]')).toBeHidden()
    const requestsAfterDisable = page.__aiaModelRequests.length
    await page.waitForTimeout(3000)
    expect(page.__aiaModelRequests.length).toBe(requestsAfterDisable)

    // Reload: the disabled choice persists and AIA stays hidden.
    await page.reload()
    await waitForLoadingScreenHidden(page)
    await page.waitForFunction(() => Boolean(window.gameState?.gameStarted), null, { timeout: 30000 })
    await page.waitForTimeout(2500)
    await expect(page.locator('[data-testid="aia-overlay"]')).toBeHidden()
    await expect(page.locator('[data-testid="aia-overlay-chip"]')).toBeHidden()

    // Re-enable in storage and reload again: the overlay returns, locked
    // because the fresh match has no AI Center.
    await page.evaluate(async() => {
      const { updateAiaSettings } = await import('/src/aia/aiaSettings.js')
      updateAiaSettings({ enabled: true })
    })
    await page.reload()
    await waitForLoadingScreenHidden(page)
    await page.waitForFunction(() => Boolean(window.gameState?.gameStarted), null, { timeout: 30000 })
    await waitForAiaStatus(page, 'locked')
    await expect(page.locator('[data-testid="aia-overlay"]')).toBeVisible()
    expect(page.__aiaPageErrors).toEqual([])
  })

  test('[E99999] opens the economy draft from the AIA overlay, uses only the configured JEV draft model and cancels with the panel', async({ page }) => {
    // Fixture-only interception of the shared JEV Ollama endpoint the economy
    // draft uses (no network, no real model, no credentials).
    const draftRequests = []
    page.__draftRequests = draftRequests
    await page.exposeFunction('recordDraftFixtureRequest', body => draftRequests.push(body))
    await page.addInitScript(() => {
      // Same isolated perk fixture as economyDraft.test.js; required by the existing parser.
      window.__AUTOMATION_PERK_MODE__ = 'allUnlocked'
      const original = window.fetch
      window.fetch = async(url, options) => {
        const target = String(url)
        if (target === 'http://localhost:11434/api/chat') {
          await window.recordDraftFixtureRequest(JSON.parse(options.body))
          return Response.json({ message: { content: 'harvester 4' } })
        }
        return original(url, options)
      }
    })
    await setupAiaFixture(page, { jevSettings: DRAFT_JEV_SETTINGS })

    // The explicit entry point lives in the bottom-left AIA overlay and is
    // requires the AIA unlock before opening the draft.
    await waitForAiaStatus(page, 'locked')
    const entry = page.locator('[data-testid="aia-economy-draft"]')
    await expect(entry).toBeVisible()
    await expect(entry).toHaveAttribute('data-draft-model', 'configured')
    await expect(entry).toBeDisabled()
    await buildOwnAiCenter(page)
    await waitForAiaStatus(page, 'ready')
    await expect(entry).toBeEnabled()
    await expect.poll(() => page.__aiaModelRequests.length).toBe(1)
    const expectOnlyCommentary = () => {
      expect(page.__aiaModelRequests.every(request => request.url === 'http://127.0.0.1:8027/v1/cfb/economy' && !request.postData.includes('Keep four harvesters'))).toBe(true)
    }

    await entry.click()
    const panel = page.locator('.economy-review')
    await expect(panel).toBeVisible()
    // Ordinary AIA commentary may tick independently; it never receives the draft.
    expectOnlyCommentary()

    // Typed request, explicit send, reviewed valid draft.
    await panel.getByLabel('English request').fill('Keep four harvesters')
    await panel.getByRole('button', { name: 'Send for draft' }).click()
    const draft = panel.getByLabel(/Editable CFBL/)
    await expect(draft).toHaveValue(/unitCount\(unitType=harvester\)\.absolute < 4/)
    await expect.poll(() => draftRequests.length).toBe(1)
    // The request went to the configured JEV draft model, not the gateway.
    expect(draftRequests[0].model).toBe('qwen2.5:3b')
    expect(draftRequests[0].messages[1]).toEqual({ role: 'user', content: 'Keep four harvesters' })
    expectOnlyCommentary()

    // Discard closes the dialog without any insertion, save or activation.
    await panel.getByRole('button', { name: 'Discard and close' }).click()
    await expect(panel).toHaveCount(0)

    // Reopen, then hide AIA through the real settings-change path: the open
    // dialog (recognition and any pending request) is cancelled with it.
    await entry.click()
    await expect(panel).toBeVisible()
    await page.evaluate(async() => {
      const { updateAiaSettings } = await import('/src/aia/aiaSettings.js')
      updateAiaSettings({ hidden: true })
      document.dispatchEvent(new CustomEvent('aiaSettingsChanged'))
    })
    await expect(panel).toHaveCount(0)
    expect(page.__aiaPageErrors).toEqual([])
  })
})

import { test, expect, devices } from '@playwright/test'

const syntheticJevSettings = {
  endpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434' },
  economicModelPool: [{
    key: 'ollama:llama3.2:3b',
    provider: 'ollama',
    model: 'llama3.2:3b',
    displayName: 'Llama 3.2 Ordinary'
  }, {
    key: 'ollama:qwen2.5:7b',
    provider: 'ollama',
    model: 'qwen2.5:7b',
    displayName: 'Qwen Ordinary'
  }]
}

async function seedOrdinaryEconomicSession(page) {
  await page.addInitScript(settings => {
    localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('tutorial-progress', JSON.stringify({ completed: true, stepIndex: 0 }))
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

  await page.goto('/?seed=11')
  await page.waitForSelector('#multiplayerPartyList')
}

async function expectJevPickerIntegration(page) {
  const partySelect = page.locator('[data-testid="multiplayer-llm-select-player2"]')
  await expect(partySelect).toBeVisible()
  await expect(partySelect.locator('option')).toContainText([
    '⚙️ Local AI',
    '🏭 JEV Llama 3.2 Ordinary',
    '🏭 JEV Qwen Ordinary'
  ])

  await partySelect.selectOption('jev:ollama:llama3.2:3b')
  await expect.poll(async() => page.evaluate(() => {
    const p2 = window.gameState?.partyStates?.find(p => p.partyId === 'player2')
    return {
      jevEconomicModelKey: p2?.jevEconomicModelKey,
      jevEconomicPilotDisplayOnly: p2?.jevEconomicPilotDisplayOnly,
      llmControlled: p2?.llmControlled,
      llmModelKey: p2?.llmModelKey
    }
  })).toEqual({
    jevEconomicModelKey: 'ollama:llama3.2:3b',
    jevEconomicPilotDisplayOnly: true,
    llmControlled: false,
    llmModelKey: null
  })

  const status = page.locator('[data-testid="multiplayer-party-jev-status-player2"]')
  await expect(status).toBeVisible()
  await expect(status).toContainText('JEV: Llama 3.2 Ordinary')
  await expect(status).toContainText('ordinary-economy')
}

async function expectJevSettingsPanelListsConfiguredModels(page) {
  await page.evaluate(() => {
    document.getElementById('mapSettingsBtn')?.click()
  })
  await expect(page.locator('#configSettingsModal')).toHaveClass(/config-modal--open/)
  await expect(page.locator('#jevPoolList')).toContainText('Llama 3.2 Ordinary')
}

test('[E10028] shows configured JEV economic model identity in the party controller picker on desktop', async({ page }) => {
  await seedOrdinaryEconomicSession(page)
  await expectJevPickerIntegration(page)
  await expectJevSettingsPanelListsConfiguredModels(page)
})

test('[E10029] shows configured JEV economic model identity in the party controller picker on phone width', async({ browser }) => {
  const context = await browser.newContext({
    ...devices['iPhone 13']
  })
  const page = await context.newPage()
  await seedOrdinaryEconomicSession(page)
  await expectJevPickerIntegration(page)
  await context.close()
})

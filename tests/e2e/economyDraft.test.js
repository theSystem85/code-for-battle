import { expect, test } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

async function openDraft(page, configured = true) {
  await page.addInitScript(() => {
    const originalFetch = window.fetch
    window.draftRequests = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.copiedDraft = text } } })
    window.fetch = async(url, options) => {
      if (String(url).endsWith('/api/chat')) {
        const count = window.draftRequests.push(JSON.parse(options.body))
        const content = count === 1 ? 'harvester 4' : 'unsupported'
        return Response.json({ message: { content } }, { status: count === 3 ? 503 : 200 })
      }
      if (String(url).includes('/api/presence')) return Response.json({})
      return originalFetch(url, options)
    }
    window.__AUTOMATION_PERK_MODE__ = 'allUnlocked'
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    window.starts = window.stops = 0
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() { window.starts++; window.speechMock = this; this.onstart() }
      abort() { window.stops++ }
    }
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.gameInstance?.gameLoop)
  await waitForLoadingScreenHidden(page)
  expect(errors).toEqual([])
  if (configured) {
    await page.locator('#helpBtn').click()
    await page.locator('[data-config-tab="runtime"]').click()
    await page.locator('[data-llm-settings-section="local-economy"] > summary').click()
    await page.locator('#jevEndpointModel').fill('qwen2.5:7b')
    await page.locator('#jevPoolAddButton').click()
    await page.locator('#jevDraftModel').selectOption({ index: 1 })
    await page.locator('#configModalCloseBtn').click()
  }
  await page.locator('#policiesBtn').click()
  await page.locator('#newAutomationSelect').selectOption('unitBuild')
  await page.getByRole('button', { name: 'Economy draft' }).click()
  const panel = page.locator('.economy-review')
  await expect(panel).toBeVisible()
  expect(await page.evaluate(() => window.starts)).toBe(0)
  return { panel, requests: () => page.evaluate(() => window.draftRequests) }
}

test('[E99700] transcribes on request and keeps reviewed edits separate from the editor', async({ page }) => {
  const { panel, requests } = await openDraft(page)
  const editor = page.locator('.policy-editor__body')
  const original = await editor.innerText()
  await panel.getByRole('checkbox').check()
  expect(await page.evaluate(() => window.starts)).toBe(0)
  await panel.getByText('Start microphone').click()
  await page.evaluate(() => window.speechMock.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'Keep four harvesters' } }] }))
  await expect(panel.getByLabel('English request')).toHaveValue('Keep four harvesters')
  expect(await requests()).toHaveLength(0)
  await panel.getByText('Send for draft').click()
  const draft = panel.getByLabel(/Editable CFBL/)
  await expect(draft).toHaveValue(/unitCount\(unitType=harvester\).absolute < 4/)
  expect(await requests()).toHaveLength(1)
  expect((await requests())[0].messages[1]).toEqual({ role: 'user', content: 'Keep four harvesters' })
  await panel.getByRole('button', { name: 'Copy validated draft' }).click()
  expect(await page.evaluate(() => window.copiedDraft)).toBe(await draft.inputValue())
  await draft.fill((await draft.inputValue()).replace('< 4', '< 0'))
  await expect(panel.getByRole('button', { name: 'Copy validated draft' })).toBeDisabled()
  await expect(panel.getByRole('status')).toContainText('original format')
  await panel.getByText('Discard and close').click()
  await expect(editor).toHaveText(original, { useInnerText: true })
})

test('[E99701] stops on blur, manual stop and close and offers typing after denial', async({ page }) => {
  const { panel, requests } = await openDraft(page, false)
  const start = panel.getByText('Start microphone')
  await expect(start).toBeDisabled()
  const enabled = panel.getByRole('checkbox')
  await enabled.check()
  await start.click()
  await enabled.uncheck()
  await expect(start).toBeDisabled()
  await enabled.check()
  await start.click()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await start.click()
  await panel.getByText('Stop microphone').click()
  await start.click()
  await page.evaluate(() => window.speechMock.onerror({ error: 'not-allowed' }))
  await expect(panel.getByRole('status')).toContainText('permission')
  await panel.getByLabel('English request').fill('Replace my ambulance')
  await expect(panel.getByText('Send for draft')).toBeDisabled()
  await start.click()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  expect(await page.evaluate(() => window.stops)).toBe(5)
  expect(await requests()).toHaveLength(0)
})

test('[E99702] handles typed ratios, unsupported replies and provider errors without stale drafts', async({ page }) => {
  const { panel, requests } = await openDraft(page)
  const input = panel.getByLabel('English request')
  const send = panel.getByText('Send for draft')
  await input.fill('Keep four harvesters per refinery')
  await send.click()
  await expect(panel.getByRole('status')).toContainText('Ratios')
  expect(await requests()).toHaveLength(0)
  await input.fill('Keep four harvesters')
  await send.click()
  await expect(panel.getByLabel(/Editable CFBL/)).toBeVisible()
  await input.fill('Replace missing service vehicles')
  await send.click()
  await expect(panel.getByRole('status')).toContainText('Unsupported')
  await send.click()
  await expect(panel.getByRole('status')).toContainText('failed')
  await expect(panel.getByLabel(/Editable CFBL/)).toBeHidden()
})

import { test, expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

test('[E99090] voice input is opt-in, editable and exercises mocked ordinary UI commands', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('tutorial-settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    window.SpeechRecognition = class {
      constructor() { window.mockVoice = this }
      start() { this.onstart?.() }
      abort() { this.aborted = true }
      say(text) {
        this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: text }, isFinal: true }] })
      }
    }
  })
  const open = async() => {
    await page.keyboard.press('i')
    await page.locator('#settingsAudioTab').click()
    await expect(page.locator('.voice-input')).toBeVisible()
  }
  await page.goto('/?seed=31&size=32&players=1')
  await waitForLoadingScreenHidden(page)
  await open()
  await expect(page.locator('.voice-enabled')).not.toBeChecked()
  expect(await page.evaluate(() => !!window.mockVoice)).toBe(false)
  await page.locator('.voice-test').fill('build two power plants')
  await expect(page.locator('.voice-test-result')).toHaveText('Build power plants × 2')
  await page.locator('#voice-pause').fill('take a break')
  await page.reload()
  await waitForLoadingScreenHidden(page)
  await open()
  await expect(page.locator('#voice-pause')).toHaveValue('take a break')
  await page.locator('.voice-toggle').click()
  await expect(page.locator('.voice-status')).toContainText('English')
  expect(await page.evaluate(() => window.mockVoice.lang)).toBe('en-US')
  await page.keyboard.press('Escape')
  // Close the settings using its actual close button if Escape was consumed.
  const modal = page.locator('#configSettingsModal')
  if (await modal.getAttribute('aria-hidden') === 'false') await modal.locator('#configModalCloseBtn').click()
  await page.evaluate(() => window.mockVoice.say('take a break'))
  await expect.poll(() => page.evaluate(() => window.gameState.gamePaused)).toBe(true)
  await page.evaluate(() => window.mockVoice.say('resume game'))
  await expect.poll(() => page.evaluate(() => window.gameState.gamePaused)).toBe(false)
  await page.evaluate(() => window.mockVoice.say('build two power plants'))
  await expect(page.locator('[data-building-type="powerPlant"] .batch-counter')).toHaveText('2')
  await page.evaluate(() => window.mockVoice.say('clear power plants'))
  await expect(page.locator('[data-building-type="powerPlant"] .batch-counter')).toBeHidden()
  await expect(page.locator('[data-building-type="powerPlant"]')).not.toHaveClass(/ready-for-placement/)
  await page.locator('.voice-badge').click()
  expect(await page.evaluate(() => window.mockVoice.aborted)).toBe(true)
  await open()
  await page.locator('.voice-toggle').click()
  await page.locator('#voice-pause').fill('new pause phrase')
  expect(await page.evaluate(() => window.mockVoice.aborted)).toBe(true)
  await page.locator('.voice-toggle').click()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  expect(await page.evaluate(() => window.mockVoice.aborted)).toBe(true)
})

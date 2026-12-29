import { test, expect } from '@playwright/test'
import { waitForLoadingScreenHidden } from './helpers/loadingScreen.js'

async function checkAudioAndVoiceLayout(page, width, height) {
  await page.setViewportSize({ width, height })
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
  })
  await page.goto('/?seed=31&size=32&players=1')
  await waitForLoadingScreenHidden(page)
  await page.keyboard.press('i')
  await page.locator('#settingsAudioTab').click()
  const voice = page.locator('.voice-input')
  await expect(voice).toBeVisible()
  const layout = await page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect()
    const catalogue = rect('.audio-catalogue')
    const player = rect('.audio-catalogue__player')
    const footer = rect('.audio-catalogue__footer')
    const voice = rect('.voice-input')
    return { catalogueBottom: catalogue.bottom, playerBottom: player.bottom, footerBottom: footer.bottom, voiceTop: voice.top, listHeight: rect('.audio-catalogue__list').height }
  })
  expect(layout.listHeight).toBeGreaterThan(30)
  expect(layout.playerBottom).toBeLessThanOrEqual(layout.voiceTop)
  expect(layout.footerBottom).toBeLessThanOrEqual(layout.voiceTop)
  expect(layout.catalogueBottom).toBeLessThanOrEqual(layout.voiceTop)
  // Both the upper player and the last part of the long command list must
  // be reachable with real clicks, rather than merely present in the DOM.
  await page.locator('[data-mode="spectrogram"]').click()
  await expect(page.locator('[data-mode="spectrogram"]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.voice-test').fill('build two power plants')
  await expect(page.locator('.voice-test-result')).toHaveText('Build power plants × 2')
  await page.locator('.voice-reset').click()
  await page.locator('.audio-catalogue__search').fill('harvester')
  await expect(page.locator('.audio-catalogue__search')).toHaveValue('harvester')
}

test('[E99991] Audio catalogue and Voice Input do not overlap at 1000×600', async({ page }) => {
  await checkAudioAndVoiceLayout(page, 1000, 600)
})

test('[E99992] Audio catalogue and Voice Input do not overlap at 390×844', async({ page }) => {
  await checkAudioAndVoiceLayout(page, 390, 844)
})

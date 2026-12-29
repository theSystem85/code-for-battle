import { expect, test } from '@playwright/test'
import { loadSharedScenario } from './helpers/loadSharedScenario.js'

// FEAT-beb962fd14f443d5bfc78eb710d7019d: the local voice is an audible layer
// of the existing ordinary oil-maintenance text notice. Headless automation
// preloads speech off, master volume 0 and the headless mute gate, so the
// recorded speech stub must never receive an utterance here; the text notice,
// its dedup and the clickable own-unit reference keep working.
test('[E11270] ordinary oil notice stays one text row per transition and silent in automation', async({ page }) => {
  await page.addInitScript(() => {
    window.__ordinaryStatusSpoken = []
    const recorder = {
      speak(utterance) {
        window.__ordinaryStatusSpoken.push({ text: utterance.text, lang: utterance.lang, volume: utterance.volume })
      },
      cancel() {},
      getVoices() { return [] },
      addEventListener() {},
      removeEventListener() {},
      resume() {}
    }
    Object.defineProperty(window, 'speechSynthesis', { value: recorder, configurable: true, writable: true })
  })
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.route('**/api/presence', route => route.fulfill({ json: { playing: 0, onlineMultiplayer: 0 } }))
  await loadSharedScenario(page, 'E08952', 'rescue-fixture')
  await page.evaluate(() => {
    const state = window.gameState
    state.gamePaused = true
    const unit = state.units.find(u => u.id === 'first-fixture')
    if (unit.type !== 'ambulance' || unit.owner !== state.humanPlayer) throw new Error('Expected own ordinary fixture ambulance')
    unit.oilLeakActive = false
  })
  // Let the independent UI observer establish its baseline on the ordinary fixture.
  await page.waitForTimeout(1000)
  await page.locator('#notificationHistoryBadge').click()
  const row = page.locator('#notificationHistoryPanel').getByRole('button', { name: /Ambulance: I’m leaking oil!/ })
  await expect(row).toHaveCount(0)
  await page.evaluate(() => { window.gameState.units.find(u => u.id === 'first-fixture').oilLeakActive = true })
  await expect(row).toHaveCount(1)
  expect(await page.evaluate(() => window.__ordinaryStatusSpoken)).toEqual([])
  await page.waitForTimeout(1650)
  await expect(row).toHaveCount(1)
  expect(await page.evaluate(() => window.__ordinaryStatusSpoken)).toEqual([])

  // The player turns the existing voice preference on through the real GUI
  // entry points: the settings-modal voice toggle and the sidebar volume
  // slider. Automation silence must survive even with voice enabled.
  await page.click('#helpBtn')
  await page.getByRole('tab', { name: 'Runtime Config' }).click()
  await page.locator('#tutorialSpeechEnabled').check()
  await page.evaluate(() => {
    const slider = document.getElementById('masterVolumeSlider')
    slider.value = '80'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    slider.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.locator('#configModalCloseBtn').click()
  await page.evaluate(() => {
    const state = window.gameState
    state.smoothScroll.targetX = -999
    state.smoothScroll.targetY = -999
  })
  await row.click()
  await expect.poll(() => page.evaluate(() => {
    const state = window.gameState
    return Number.isFinite(state.smoothScroll.targetX) && state.smoothScroll.targetX >= 0 && state.smoothScroll.targetY >= 0
  })).toBe(true)

  // Clear and re-leak: one more text row, still no queued speech in automation.
  await page.evaluate(() => { window.gameState.units.find(u => u.id === 'first-fixture').oilLeakActive = false })
  await page.waitForTimeout(1000)
  await page.evaluate(() => { window.gameState.units.find(u => u.id === 'first-fixture').oilLeakActive = true })
  await expect(row).toHaveCount(2)
  expect(await page.evaluate(() => window.__ordinaryStatusSpoken)).toEqual([])
})

test('[E99975] existing ordinary service fire status creates its own clickable notification', async({ page }) => {
  await page.route(/\.(?:mp3|ogg|wav)(?:\?|$)/i, route => route.abort())
  await page.route('**/api/presence', route => route.fulfill({ json: { playing: 0, onlineMultiplayer: 0 } }))
  await loadSharedScenario(page, 'E08952', 'rescue-fixture')
  await page.evaluate(() => {
    const state = window.gameState
    state.gamePaused = true
    const unit = state.units.find(u => u.id === 'first-fixture')
    if (unit.type !== 'ambulance' || unit.owner !== state.humanPlayer) throw new Error('Expected own fixture ambulance')
    unit.oilBurningUntil = 0
    unit.oilLeakActive = false
  })
  await page.waitForTimeout(1000)
  await page.locator('#notificationHistoryBadge').click()
  const row = page.locator('#notificationHistoryPanel').getByRole('button', { name: /Ambulance: I’m on fire!/ })
  await expect(row).toHaveCount(0)
  await page.evaluate(() => {
    const state = window.gameState
    state.units.find(u => u.id === 'first-fixture').oilBurningUntil = state.simulationTime + 4500
  })
  await expect(row).toHaveCount(1)
  await page.waitForTimeout(1650)
  await expect(row).toHaveCount(1)
  await page.evaluate(() => {
    window.gameState.smoothScroll.targetX = -999
    window.gameState.smoothScroll.targetY = -999
  })
  await row.click()
  await expect.poll(() => page.evaluate(() => window.gameState.smoothScroll.targetX >= 0 && window.gameState.smoothScroll.targetY >= 0)).toBe(true)
  await page.evaluate(() => { window.gameState.units.find(u => u.id === 'first-fixture').oilBurningUntil = 0 })
  await page.waitForTimeout(1000)
  await page.evaluate(() => {
    const state = window.gameState
    state.units.find(u => u.id === 'first-fixture').oilBurningUntil = state.simulationTime + 4500
  })
  await expect(row).toHaveCount(2)
})

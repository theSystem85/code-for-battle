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

test('[E99100] local cheat console and save commands use normal UI via mocked speech', async({ page }) => {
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
  await page.goto('/?seed=31&size=32&players=1')
  await waitForLoadingScreenHidden(page)
  // Establish an isolated local, non-recording one-player test match; never a live peer.
  await page.evaluate(() => {
    const s = window.gameState
    s.partyStates = [{ partyId: s.humanPlayer, owner: 'Human', aiActive: false }]
    s.multiplayerSession = { localRole: 'host', isRemote: false, status: 'idle' }
    if (s.replay) s.replay.recordingActive = false
  })
  await page.keyboard.press('i')
  await page.locator('#settingsAudioTab').click()
  await page.locator('.voice-toggle').click()
  await page.locator('#configModalCloseBtn').click()
  await page.evaluate(() => window.mockVoice.say('open cheat menu'))
  await expect(page.locator('#cheat-dialog-overlay')).toBeVisible()
  expect(await page.evaluate(() => {
    const before = window.gameState.money
    window.mockVoice.say('cheat give 1000')
    return window.gameState.money - before
  })).toBe(1000)
  await page.evaluate(() => window.mockVoice.say('cheat give 7777'))
  await expect(page.locator('.voice-badge')).toContainText('Command not recognised')
  await page.locator('#cheat-close').click()
  await page.evaluate(() => {
    document.getElementById('saveLabelInput').value = 'Voice test'
    window.mockVoice.say('save game')
  })
  await expect(page.locator('#saveGamesList')).toContainText('Voice test')
  // Connected peer state must not open the cheat dialogue.
  await page.evaluate(() => {
    window.gameState.multiplayerSession.status = 'connected'
    window.mockVoice.say('open cheat menu')
  })
  await expect(page.locator('#cheat-dialog-overlay')).toHaveCount(0)
  await expect(page.locator('.voice-badge')).toContainText('Cheats unavailable outside local play')
  await page.locator('.voice-badge').click()
})

test('[E99110] mocked voice selection picks one/all own visible service units only', async({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rts_tutorial_settings', JSON.stringify({ showTutorial: false, speechEnabled: false }))
    localStorage.setItem('rts_tutorial_progress', JSON.stringify({ completed: true, stepIndex: 0 }))
    window.SpeechRecognition = class {
      constructor() { window.mockVoice = this }
      start() { this.onstart?.() }
      abort() { this.aborted = true }
      say(text) { this.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: text }, isFinal: true }] }) }
    }
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?seed=31&size=64&players=1')
  await waitForLoadingScreenHidden(page)
  const skip = page.getByRole('button', { name: 'Skip tutorial', exact: true })
  if (await skip.isVisible()) await skip.click()
  await page.evaluate(() => {
    const s = window.gameState
    const units = window.gameInstance.units
    s.gamePaused = true
    s.shadowOfWarEnabled = false
    s.scrollOffset.x = 0
    s.scrollOffset.y = 0
    const own = s.humanPlayer
    const spawn = (owner, x, y) => {
      const known = new Set(units)
      s.cursorX = x
      s.cursorY = y
      window.cheatSystem.processCheatCode('harvester 1 ' + owner)
      const unit = units.find(u => !known.has(u) && u.type === 'harvester')
      if (!unit) throw Error('Could not prepare ordinary service fixture')
      unit.x = x
      unit.y = y
      unit.owner = owner
      return unit
    }
    const a = spawn(own, 300, 240), b = spawn(own, 400, 280), offscreen = spawn(own, 1800, 1700)
    // An ordinary service fixture of another party, never a command target.
    const foreign = spawn(own, 500, 300)
    foreign.owner = 'player2'
    for (const unit of units) if (unit.type === 'harvester' && ![a,b,offscreen,foreign].includes(unit)) unit.x = 1800
    window.voiceSelectionFixtures = { a: a.id, b: b.id, offscreen: offscreen.id, foreign: foreign.id }
  })
  await page.keyboard.press('i')
  await page.locator('#settingsAudioTab').click()
  await page.locator('.voice-toggle').click()
  await page.locator('#configModalCloseBtn').click()
  const selected = () => page.evaluate(() => window.selectedUnitsRef.map(u => u.id))
  const ids = await page.evaluate(() => window.voiceSelectionFixtures)
  await page.evaluate(() => window.mockVoice.say('select one harvester'))
  expect(await selected()).toEqual([ids.a])
  await page.evaluate(() => window.mockVoice.say('select all harvesters'))
  expect((await selected()).sort()).toEqual([ids.a, ids.b].sort())
  await page.evaluate(() => window.mockVoice.say('select all ambulances'))
  expect((await selected()).sort()).toEqual([ids.a, ids.b].sort())
  await page.locator('.voice-badge').click()
})

import { expect, test } from '@playwright/test'
import { prepareRegressionScenario } from './helpers/regressionScenario.js'

test('[E99930] cancels a held perk and awards a completed hold exactly once', async({ page, request }) => {
  const probeAudio = process.env.CFB_PERK_AUDIO_PROBE === '1'
  if (probeAudio) await page.addInitScript(() => {
    window.__PLAYWRIGHT_MUTE_AUDIO__ = false
    window.__perkAudioEvents = []
    for (const action of ['start', 'stop']) {
      const original = window.AudioBufferSourceNode.prototype[action]
      window.AudioBufferSourceNode.prototype[action] = function(...args) {
        if (this.__cfbSoundPath?.includes('perkResearch')) {
          window.__perkAudioEvents.push({ action, path: this.__cfbSoundPath, loop: this.loop })
        }
        return original.apply(this, args)
      }
    }
  })
  await prepareRegressionScenario(page, 521, 64, 60000)
  await page.evaluate(async() => {
    const { adjustPerkStars, resetPerkState } = await import('/src/perks/perkState.js')
    const { openPerkTree } = await import('/src/ui/perks/perkTree.js')
    const human = window.__regression.human
    window.__regression.building('commandCenter', human, 31, 28)
    resetPerkState()
    adjustPerkStars(human, 10)
    openPerkTree('command', 'cc.base.start')
  })
  const node = page.locator('[data-perk-id="cc.base.start"]')
  await expect(node).toBeVisible()
  if (probeAudio) {
    await node.click()
    await page.evaluate(async() => {
      const { getSharedAudioContext, setMasterVolume } = await import('/src/sound.js')
      const audio = getSharedAudioContext()
      if (!audio) throw new Error('AudioContext unavailable; run with VITE_HEADLESS_E2E_MUTE_AUDIO=0')
      setMasterVolume(0.5)
      await audio.resume()
    })
  }
  await node.focus()
  await page.keyboard.down('Space')
  await expect(node).toHaveClass(/is-holding/)
  if (probeAudio) {
    await expect.poll(() => page.evaluate(() => window.__perkAudioEvents.some(e => e.action === 'start' && e.loop && e.path.includes('perkResearchLoop')))).toBe(true)
  }
  await page.keyboard.up('Space')
  if (probeAudio) {
    await expect.poll(() => page.evaluate(() => window.__perkAudioEvents.some(e => e.action === 'stop' && e.path.includes('perkResearchLoop')))).toBe(true)
  }
  await expect(node).not.toHaveClass(/is-owned/)
  await node.focus()
  await page.keyboard.down('Space')
  await expect(node).toHaveClass(/is-owned/, { timeout: 5000 })
  await page.keyboard.up('Space')
  if (probeAudio) {
    await expect.poll(() => page.evaluate(() => window.__perkAudioEvents.filter(e => e.action === 'start' && !e.loop && e.path.includes('perkResearchComplete')).length)).toBe(1)
  }
  // Standard automated browser sessions intentionally mute physical audio.
  // Validate both actual shipped PCM assets through the browser-facing URLs.
  for (const file of ['perkResearchLoop.wav', 'perkResearchComplete.wav']) {
    const asset = await request.get('/sound/' + file)
    expect(asset.ok()).toBe(true)
    expect((await asset.body()).subarray(0, 4).toString()).toBe('RIFF')
  }
})

import { expect, test } from '@playwright/test'

// Run with npm run test:e2e:narration (a dedicated app-audio-enabled server).
// A regular Chrome UA bypasses the application's HeadlessChrome mute guard;
// Chromium's output-device mute can remain on while native media still decodes.
test.use({ userAgent: 'Mozilla/5.0 Chrome/145.0.0.0 Safari/537.36' })

// TEST-569743e8af234ab699b1195f9902bf69
test('[E00235] plays the installed guided recordings and falls back for revised tutorial copy', async({ page }) => {
  await page.goto('/?seed=41&size=64&players=2&oreFields=8')
  await page.waitForFunction(() => window.gameState?.gameStarted && window.tutorialSystem)
  await page.mouse.click(10, 10)
  await page.evaluate(async() => {
    const { setMasterVolume, unlockAudioContext } = await import('/src/sound.js')
    setMasterVolume(0.5)
    await unlockAudioContext()
    const { isHeadlessAudioMuted } = await import('/src/utils/headlessAudioMute.js')
    if (isHeadlessAudioMuted()) throw new Error('Recorded playback verification requires application audio unmuted')
    const t = window.tutorialSystem
    t.stop()
    t.settings.speechEnabled = true
    t.settings.showTutorial = true
    // Hold tasks open so native audio can finish without starting another clip.
    t.steps = t.steps.map(step => ({ ...step, completion: () => false }))
    t.active = true
    t.showUI()
    // Observe native HTMLAudioElements without replacing play() or media events.
    const NativeAudio = window.Audio
    window.Audio = function(src) {
      const audio = new NativeAudio(src)
      if (src?.includes('/sound/tutorial/')) {
        window.testNarrationAudio = audio
        audio.playbackRate = 8
      }
      return audio
    }

    // The Advanced Tutorial announcement revised the welcome narration.
    // The archived welcome recording has different words and must yield to TTS.
    t.settings.preferredInputMethod = 'mouse-keyboard'
    t.stepIndex = t.steps.findIndex(step => step.id === 'welcome')
    t.speakWithTts = text => { window.testNarrationFallback = text }
    t.runCurrentStep()
    t.speakWithTts = text => { throw new Error(`Archived narration fell back to TTS: ${text}`) }
  })
  expect(await page.evaluate(() => window.testNarrationFallback)).toContain('Advanced Tutorial')
  expect(await page.evaluate(() => window.testNarrationAudio)).toBeUndefined()
  const variants = [
    ['mouse-keyboard', 'welcome', 0], ['mouse-keyboard', 'build-power', 1],
    ['mouse-keyboard', 'build-refinery', 2], ['mouse-keyboard', 'build-vehicle-factory', 3],
    ['mouse-keyboard', 'build-harvester', 4], ['mouse-keyboard', 'select-group', 5],
    ['mouse-keyboard', 'tank-rally', 6], ['mouse-keyboard', 'tank-control', 7],
    ['mouse-keyboard', 'crew-system', 8], ['mouse-keyboard', 'tech-tree', 9],
    ['mouse-keyboard', 'settings-help', 10], ['touch', 'select-group', 11], ['touch', 'tank-rally', 12]
  ]
  for (const [method, id, index] of variants) {
    const file = `/sound/tutorial/${id}-guided-${index}.mp3`
    await page.evaluate(async({ method, id, file }) => {
      const { TUTORIAL_NARRATION_CLIPS } = await import('/src/ui/tutorialSystem/narrationManifest.js')
      const clip = TUTORIAL_NARRATION_CLIPS.find(clip => clip.file === file)
      if (!clip?.inputMethods.some(input => input === '*' || input === method)) throw new Error(`Missing archived recording: ${file}`)
      const t = window.tutorialSystem
      t.stopSpeech()
      t.settings.preferredInputMethod = method
      t.stepIndex = t.steps.findIndex(step => step.id === id)
      if (t.stepIndex < 0) throw new Error(`Missing tutorial step: ${id}`)
      window.testNarrationAudio = undefined
      t.speak(clip.text, id)
    }, { method, id, file })
    await expect.poll(() => page.evaluate(() => {
      const a = window.testNarrationAudio
      return a && !a.muted && a.volume > 0 && !a.paused && a.currentTime > 0 && a.readyState >= 2
    })).toBe(true)
    expect(await page.evaluate(() => new URL(window.testNarrationAudio.src).pathname)).toBe(file)
    await page.waitForFunction(() => window.testNarrationAudio.ended)
    expect(await page.evaluate(() => window.tutorialSystem.speaking)).toBe(false)
  }
  await page.evaluate(() => window.tutorialSystem.stop())
})

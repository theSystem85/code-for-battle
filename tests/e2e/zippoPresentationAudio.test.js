import { expect, test } from '@playwright/test'

// Decode the shipped audio using the real browser codec without playing it
// through the operating system or requesting any external audio services.
test('[E09842] local Zippo catalogue files decode as six original mono assets', async({ page }) => {
  await page.goto('/?seed=418&size=64&players=2', { waitUntil: 'domcontentloaded' })
  const decoded = await page.evaluate(async() => {
    const { AUDIO_CATALOGUE } = await import('/src/audio/audioCatalogue.js')
    const rows = AUDIO_CATALOGUE.filter(row => row.id.startsWith('sound-zippo-'))
    const context = new window.OfflineAudioContext(1, 44100, 44100)
    const result = []
    for (const row of rows) {
      const response = await fetch('/' + row.file)
      if (!response.ok) throw new Error('Missing local asset: ' + row.file)
      const buffer = await context.decodeAudioData(await response.arrayBuffer())
      result.push({ id: row.id, duration: buffer.duration, channels: buffer.numberOfChannels, loop: row.loop })
    }
    return result
  })
  expect(decoded).toHaveLength(6)
  expect(decoded.every(row => row.channels === 1 && row.duration > 0.5 && row.duration < 5)).toBe(true)
  expect(decoded.filter(row => row.loop)).toEqual([
    expect.objectContaining({ id: 'sound-zippo-fire-ambience', duration: expect.closeTo(4, 1) })
  ])
})

import { test, expect } from '@playwright/test'

test('[E13102] original civilian launch and landing audio assets decode in real Chromium', async({ page }) => {
  await page.route('**/__civilian-audio-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }))
  await page.goto('/__civilian-audio-fixture')
  const result = await page.evaluate(async() => {
    const context = new window.AudioContext()
    try {
      return await Promise.all(['civilianLaunch.mp3', 'civilianLanding.mp3'].map(async name => {
        const response = await fetch('/sound/' + name)
        if (!response.ok) throw new Error(name + ' unavailable')
        const buffer = await context.decodeAudioData(await response.arrayBuffer())
        const samples = buffer.getChannelData(0)
        let peak = 0, power = 0
        for (const sample of samples) {
          peak = Math.max(peak, Math.abs(sample))
          power += sample * sample
        }
        return { name, duration: buffer.duration, channels: buffer.numberOfChannels, peak, rms: Math.sqrt(power / samples.length) }
      }))
    } finally { await context.close() }
  })
  expect(result.map(x => x.channels)).toEqual([2, 2])
  expect(result[0].duration).toBeCloseTo(7, 1)
  expect(result[1].duration).toBeCloseTo(6, 1)
  for (const item of result) {
    expect(item.peak).toBeGreaterThan(.4)
    expect(item.peak).toBeLessThan(1)
    expect(item.rms).toBeGreaterThan(.12)
  }
})

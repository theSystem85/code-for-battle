import { afterEach, describe, expect, it } from 'vitest'

import { isHeadlessAudioMuted } from '../../src/utils/headlessAudioMute.js'

const originalWebdriver = Object.getOwnPropertyDescriptor(window.navigator, 'webdriver')
const originalUserAgent = Object.getOwnPropertyDescriptor(window.navigator, 'userAgent')

function setNavigatorValue(property, value) {
  Object.defineProperty(window.navigator, property, {
    configurable: true,
    value
  })
}

describe('isHeadlessAudioMuted', () => {
  afterEach(() => {
    if (originalWebdriver) {
      Object.defineProperty(window.navigator, 'webdriver', originalWebdriver)
    } else {
      delete window.navigator.webdriver
    }

    if (originalUserAgent) {
      Object.defineProperty(window.navigator, 'userAgent', originalUserAgent)
    } else {
      delete window.navigator.userAgent
    }

    delete globalThis.__PLAYWRIGHT_MUTE_AUDIO__
  })

  it('[U01899] returns true for automated headless chrome', () => {
    setNavigatorValue('webdriver', true)
    setNavigatorValue('userAgent', 'Mozilla/5.0 HeadlessChrome/124.0.0.0 Safari/537.36')

    expect(isHeadlessAudioMuted()).toBe(true)
  })

  it('[U07544] silences headed automation unless a media test opts in', () => {
    setNavigatorValue('webdriver', true)
    setNavigatorValue('userAgent', 'Chrome')
    expect(isHeadlessAudioMuted()).toBe(true)
    globalThis.__PLAYWRIGHT_MUTE_AUDIO__ = false
    expect(isHeadlessAudioMuted()).toBe(false)
  })

  it('[U01900] returns false for non-headless browsers', () => {
    setNavigatorValue('webdriver', false)
    setNavigatorValue('userAgent', 'Mozilla/5.0 Chrome/124.0.0.0 Safari/537.36')

    expect(isHeadlessAudioMuted()).toBe(false)
  })

  it('[U01901] supports an explicit global mute override', () => {
    globalThis.__PLAYWRIGHT_MUTE_AUDIO__ = true

    expect(isHeadlessAudioMuted()).toBe(true)
  })

  it('[U01902] supports an explicit Vite env mute flag', () => {
    const previousValue = import.meta.env.VITE_HEADLESS_E2E_MUTE_AUDIO
    import.meta.env.VITE_HEADLESS_E2E_MUTE_AUDIO = '1'

    expect(isHeadlessAudioMuted()).toBe(true)

    if (previousValue === undefined) {
      delete import.meta.env.VITE_HEADLESS_E2E_MUTE_AUDIO
    } else {
      import.meta.env.VITE_HEADLESS_E2E_MUTE_AUDIO = previousValue
    }
  })
})

it('[U07545] restores the player volume only after the last benchmark exits', async() => {
  const { suspendTutorialForBenchmark } = await import('../../src/benchmark/tutorialGuard.js')
  const sound = await import('../../src/sound.js')
  sound.setMasterVolume(0.7)
  const release = suspendTutorialForBenchmark()
  const finish = suspendTutorialForBenchmark()
  expect(sound.getEffectsVolume()).toBe(0)
  release()
  expect(sound.getMusicVolume()).toBe(0)
  finish()
  expect(sound.getMasterVolume()).toBe(0.7)
})

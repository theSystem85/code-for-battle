import { describe, expect, it } from 'vitest'
import { setGamePauseIcon } from '../../src/ui/pauseButtonIcon.js'

describe('game playback control', () => {
  it('[U98405] reflects paused and running states without relying on glyph rendering', () => {
    document.body.innerHTML = '<button id="pauseBtn"><span class="play-pause-icon"></span></button>'
    const button = document.getElementById('pauseBtn')
    const icon = button.querySelector('.play-pause-icon')
    setGamePauseIcon(true)
    expect(icon.dataset.playbackIcon).toBe('play')
    expect(button.getAttribute('aria-label')).toBe('Resume game')
    setGamePauseIcon(false)
    expect(icon.dataset.playbackIcon).toBe('pause')
    expect(button.getAttribute('aria-label')).toBe('Pause game')
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { initUserDocs } from '../../src/ui/userDocs.js'

vi.mock('../../src/ui/releaseDigest.js', () => ({ createReleaseDigest: vi.fn(), getManualReleaseDigest: vi.fn() }))

describe('PWA document navigation', () => {
  beforeEach(() => {
    document.body.className = 'pwa-standalone'
    document.body.innerHTML = '<button id="pauseBtn"><span class="play-pause-icon">⏸</span></button><a id="legal" href="/privacy" target="_blank">Privacy</a><button id="userDocsBtn">Manual</button><div id="userDocsModal" class="hidden"><h2 id="userDocsTitle"></h2><button id="userDocsCloseBtn">Back to game</button><iframe id="userDocsFrame"></iframe></div>'
    gameState.gamePaused = false
    initUserDocs()
  })

  it('[U07493] pauses and embeds legal content without navigating away, then closes in place', () => {
    const link = document.getElementById('legal')
    link.focus()
    link.click()
    expect(gameState.gamePaused).toBe(true)
    expect(document.getElementById('userDocsFrame').getAttribute('src')).toBe(new URL('/privacy', window.location.href).href)
    expect(document.getElementById('userDocsModal').classList.contains('hidden')).toBe(false)
    document.getElementById('userDocsCloseBtn').click()
    expect(document.getElementById('userDocsModal').classList.contains('hidden')).toBe(true)
    expect(document.activeElement).toBe(link)
    expect(gameState.gamePaused).toBe(true)
  })

  it('[U07494] pauses when a standalone game enters the background', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(gameState.gamePaused).toBe(true)
    hidden.mockRestore()
  })
})

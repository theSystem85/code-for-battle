import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { FPSDisplay } from '../../src/ui/fpsDisplay.js'
import { LOADING_SCREEN_DIAGNOSTIC_EVENT } from '../../src/pwa/sessionErrors.js'

vi.mock('../../src/network/gameCommandSync.js', () => ({ getNetworkStats: () => ({ bytesSent: 0, bytesReceived: 0 }), isLockstepEnabled: () => false }))
vi.mock('../../src/benchmark/benchmarkTracker.js', () => ({ notifyBenchmarkFrame: vi.fn() }))
vi.mock('../../src/ai/llmSettings.js', () => ({ getLlmSettings: () => ({}) }))
vi.mock('../../src/rendering/rendererBackendSelection.js', () => ({ getRendererFrameReport: () => ({}), formatRendererOverlayBackend: () => '' }))

describe('P-key performance HUD microstutter row', () => {
  beforeEach(() => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    document.body.innerHTML = '<div id="fpsDisplay"><div id="fpsValue"></div><div id="frameMicrostutters">Microstutters (10s): 0</div></div>'
    gameState.fpsVisible = true
    window.dispatchEvent(new CustomEvent(LOADING_SCREEN_DIAGNOSTIC_EVENT, { detail: { action: 'hidden' } }))
  })
  afterEach(() => {
    vi.restoreAllMocks()
    gameState.fpsVisible = false
  })

  it('[U08954] samples while active and only writes the row on the existing HUD refresh', () => {
    const display = new FPSDisplay()
    const row = document.getElementById('frameMicrostutters')
    display.updateFPS(10, true)
    display.updateFPS(50, true)
    display.updateFPS(90, true)
    expect(row.textContent).toBe('Microstutters (10s): 0')
    display.updateDisplay(1000)
    expect(row.textContent).toBe('Microstutters (10s): 2')
    display.updateDisplay(1050)
    expect(row.textContent).toBe('Microstutters (10s): 2')
    display.updateDisplay(11000)
    expect(row.textContent).toBe('Microstutters (10s): 0')
  })

  it('[U08955] interrupts frame continuity across hidden and loading lifecycle transitions', () => {
    const display = new FPSDisplay()
    display.updateFPS(10, true)
    display.updateFPS(50, true)
    document.dispatchEvent(new Event('visibilitychange'))
    // No RAF while hidden; this first resumed callback must not count the gap.
    display.updateFPS(5000, true)
    window.dispatchEvent(new CustomEvent(LOADING_SCREEN_DIAGNOSTIC_EVENT, { detail: { action: 'shown' } }))
    display.updateFPS(5050, true)
    display.updateFPS(7000, true)
    window.dispatchEvent(new CustomEvent(LOADING_SCREEN_DIAGNOSTIC_EVENT, { detail: { action: 'hidden' } }))
    display.updateFPS(8000, true)
    display.updateFPS(8040, true)
    display.updateFPS(9000, false)
    display.updateFPS(9040, true)
    expect(display.microstutterCounter.count(9040)).toBe(2)
    display.resetMicrostutters()
    expect(display.microstutterCounter.count(9040)).toBe(0)
  })
})

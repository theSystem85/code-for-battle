import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { setupTouchEvents } from '../../src/input/mouseTouch.js'

vi.mock('../../src/game/remoteControl.js', () => ({ suspendRemoteControlAutoFocus: vi.fn() }))
vi.mock('../../src/replaySystem.js', () => ({ isReplayModeActive: () => false }))

describe('map touch gesture recovery', () => {
  const canvas = document.createElement('canvas')
  const handler = {
    activeTouchPointers: new Map(),
    attackGroupHandler: {},
    longPressDuration: 500,
    handleRightMouseDown: vi.fn(() => { gameState.isRightDragging = true }),
    handleRightMouseUp: vi.fn(() => { gameState.isRightDragging = false }),
    handleRightDragScrolling: vi.fn(),
    handleLeftMouseDown: vi.fn(),
    handleLeftMouseUp: vi.fn(),
    updateEnemyHover: vi.fn()
  }
  const cursorManager = { updateCustomCursor: vi.fn() }
  document.body.appendChild(canvas)
  setupTouchEvents(handler, canvas, [], [], [], [], {}, {}, cursorManager)

  function pointer(type, id, { x = 20, isPrimary = false } = {}) {
    canvas.dispatchEvent(new window.PointerEvent(type, {
      bubbles: true, cancelable: true, pointerType: 'touch', pointerId: id, isPrimary, clientX: x
    }))
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    Object.assign(gameState, { buildingPlacementMode: false, mobileBuildPaintMode: false, sellMode: false, repairMode: false })
  })
  afterEach(() => {
    window.dispatchEvent(new Event('blur'))
    vi.useRealTimers()
  })

  it('[U07500] recovers when a menu consumes release before the canvas gets it', () => {
    pointer('pointerdown', 1, { isPrimary: true })
    window.addEventListener('pointerup', event => event.stopImmediatePropagation(), { capture: true, once: true })
    pointer('pointerup', 1)
    pointer('lostpointercapture', 1)
    vi.advanceTimersByTime(600)
    expect(handler.handleRightMouseDown).not.toHaveBeenCalled()

    pointer('pointerdown', 2, { isPrimary: true })
    pointer('pointerup', 2)
    expect(handler.handleLeftMouseUp).toHaveBeenCalledOnce()
  })

  it('[U07501] discards an orphaned pointer when the browser starts a new touch sequence', () => {
    pointer('pointerdown', 1, { isPrimary: true })
    pointer('pointerdown', 2, { isPrimary: true })
    pointer('pointerup', 2)
    vi.advanceTimersByTime(600)
    expect(handler.handleRightMouseDown).not.toHaveBeenCalled()
    expect(handler.handleLeftMouseUp).toHaveBeenCalledOnce()
  })

  it('[U07502] pans with two fingers and ignores the remaining finger until release', () => {
    pointer('pointerdown', 1, { isPrimary: true })
    pointer('pointerdown', 2)
    pointer('pointermove', 2, { x: 50 })
    expect(handler.handleRightDragScrolling).toHaveBeenCalledOnce()
    pointer('pointerup', 2, { x: 50 })
    vi.advanceTimersByTime(600)
    pointer('pointermove', 1, { x: 60 })
    pointer('pointerup', 1, { x: 60 })
    expect(handler.handleRightMouseDown).toHaveBeenCalledOnce()
    expect(handler.handleRightDragScrolling).toHaveBeenCalledOnce()
    expect(handler.handleLeftMouseUp).not.toHaveBeenCalled()
  })

  it.each(['pointercancel', 'placement', 'blur'])('[U07503] clears a pan on %s and accepts the next tap', interruption => {
    pointer('pointerdown', 1, { isPrimary: true })
    pointer('pointerdown', 2)
    if (interruption === 'placement') {
      gameState.buildingPlacementMode = true
      pointer('pointermove', 1)
      gameState.buildingPlacementMode = false
    } else if (interruption === 'blur') {
      window.dispatchEvent(new Event('blur'))
    } else {
      pointer('pointercancel', 1)
    }
    expect(handler.handleRightMouseUp).toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything(), cursorManager, { preserveSelection: true }
    )
    expect(gameState.isRightDragging).toBe(false)
    pointer('pointerdown', 3, { isPrimary: true })
    pointer('pointerup', 3)
    expect(handler.handleLeftMouseUp).toHaveBeenCalledOnce()
  })

  it('[U07504] still supports an intentional single-finger hold and drag', () => {
    pointer('pointerdown', 1, { isPrimary: true })
    vi.advanceTimersByTime(600)
    pointer('pointermove', 1, { x: 60 })
    pointer('pointerup', 1, { x: 60 })
    expect(handler.handleRightDragScrolling).toHaveBeenCalledOnce()
    expect(handler.handleRightMouseUp).toHaveBeenCalledOnce()
  })
})

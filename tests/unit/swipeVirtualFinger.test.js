import { afterEach, describe, expect, it } from 'vitest'
import { createSwipePicker } from '../../src/ui/policies/swipePicker.js'
import {
  SWIPE_FINGER_DEAD_ZONE,
  SWIPE_FINGER_MAX_SPEED,
  clampFingerCenter,
  deliverFingerContact,
  elementUnderFinger,
  moveFinger,
  stickDeflectionVelocity
} from '../../src/ui/policies/swipeFinger.js'

function box(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() { return this } }
}

describe('swipe finger movement', () => {
  it('[U07431] keeps the dead zone still and accelerates gently toward full speed', () => {
    expect(stickDeflectionVelocity(0, 0)).toEqual({ x: 0, y: 0 })
    expect(stickDeflectionVelocity(SWIPE_FINGER_DEAD_ZONE, 0)).toEqual({ x: 0, y: 0 })
    expect(stickDeflectionVelocity(0, -0.19)).toEqual({ x: 0, y: 0 })
    expect(stickDeflectionVelocity(Number.NaN, 1)).toEqual({ x: 0, y: 0 })

    const nudge = stickDeflectionVelocity(SWIPE_FINGER_DEAD_ZONE + 0.04, 0)
    expect(nudge.y).toBe(0)
    expect(nudge.x).toBeGreaterThan(0)
    expect(nudge.x).toBeLessThan(1)

    const half = stickDeflectionVelocity(0.6, 0)
    expect(half.x).toBeCloseTo(SWIPE_FINGER_MAX_SPEED / 4)
    expect(half.x).toBeLessThan(SWIPE_FINGER_MAX_SPEED / 2)

    expect(stickDeflectionVelocity(-1, 0).x).toBeCloseTo(-SWIPE_FINGER_MAX_SPEED)
    const diagonal = stickDeflectionVelocity(0.6, 0.8)
    expect(diagonal.x).toBeCloseTo(0.6 * SWIPE_FINGER_MAX_SPEED)
    expect(diagonal.y).toBeCloseTo(0.8 * SWIPE_FINGER_MAX_SPEED)
  })

  it('[U07432] moves with the capped step and keeps the fingertip inside the modal', () => {
    const bounds = { left: 10, top: 20, right: 210, bottom: 120 }
    const nudged = moveFinger({ x: 40, y: 50 }, { x: 100, y: -50 }, 1, bounds, 40)
    expect(nudged).toEqual({ x: 45, y: 47.5 })

    const clamped = moveFinger({ x: 180, y: 50 }, { x: 1000, y: 1000 }, 0.05, bounds, 40)
    expect(clamped.x).toBe(190)
    expect(clamped.y).toBe(100)
    expect(clampFingerCenter(0, 0, { left: 0, top: 0, right: 30, bottom: 20 }, 40)).toEqual({ x: 15, y: 10 })
    expect(moveFinger({ x: 40, y: 50 }, { x: 80, y: 0 }, Number.NaN, bounds).x).toBe(40)
  })
})

describe('swipe finger hit testing', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('[U07433] hit-tests through a pointer-events barrier and restores it', () => {
    const seen = []
    const bank = document.createElement('div')
    bank.style.pointerEvents = 'none'
    const button = document.createElement('button')
    button.dataset.row = '1'
    button.textContent = 'Build units'
    const doc = {
      elementFromPoint(x, y) {
        seen.push({ x, y, pointerEvents: bank.style.pointerEvents })
        return button
      }
    }
    expect(elementUnderFinger(doc, 12, 34, bank)).toBe(button)
    expect(seen).toEqual([{ x: 12, y: 34, pointerEvents: 'auto' }])
    expect(bank.style.pointerEvents).toBe('none')
  })

  it('[U07434] maps a drag to the row tracker and a tap to the button', () => {
    const button = document.createElement('button')
    button.dataset.row = '2'
    const tracked = []
    const activated = []
    const handlers = {
      track: (event, options) => tracked.push({ event, options }),
      activate: (target, point) => activated.push({ target, point })
    }
    const drag = deliverFingerContact(button, 'drag', { x: 8, y: 9 }, handlers)
    expect(drag).toMatchObject({ type: 'drag', row: 2, button, target: button })
    expect(tracked).toEqual([{
      event: { clientX: 8, clientY: 9, target: button, buttons: 1 },
      options: { commitSwipe: true }
    }])
    const hover = deliverFingerContact(button, 'hover', { x: 1, y: 2 }, handlers)
    expect(hover.type).toBe('hover')
    expect(tracked.at(-1).options).toEqual({ commitSwipe: false })
    expect(tracked.at(-1).event.buttons).toBe(0)
    const tap = deliverFingerContact(button, 'tap', { x: 3, y: 4 }, handlers)
    expect(tap.type).toBe('tap')
    expect(activated).toEqual([{ target: button, point: { x: 3, y: 4 } }])
  })
})

describe('swipe picker stick finger', () => {
  const rects = new WeakMap()
  let originalRect
  let originalHit
  let frames
  let frameId
  let originalFrame
  let originalCancel

  function installFrameLoop() {
    frames = new Map()
    frameId = 0
    originalFrame = globalThis.requestAnimationFrame
    originalCancel = globalThis.cancelAnimationFrame
    globalThis.requestAnimationFrame = callback => {
      const id = ++frameId
      frames.set(id, callback)
      return id
    }
    globalThis.cancelAnimationFrame = id => frames.delete(id)
  }

  function flush(now) {
    const batch = [...frames.values()]
    frames.clear()
    for (const callback of batch) callback(now)
  }

  afterEach(() => {
    window.HTMLElement.prototype.getBoundingClientRect = originalRect
    document.elementFromPoint = originalHit
    globalThis.requestAnimationFrame = originalFrame
    globalThis.cancelAnimationFrame = originalCancel
    document.body.replaceChildren()
  })

  function mountPicker(advanced) {
    originalRect = window.HTMLElement.prototype.getBoundingClientRect
    originalHit = document.elementFromPoint
    installFrameLoop()
    window.HTMLElement.prototype.getBoundingClientRect = function() {
      return rects.get(this) || originalRect.call(this)
    }
    const host = document.createElement('div')
    host.className = 'automation-phone'
    const dialog = document.createElement('div')
    host.append(dialog)
    document.body.append(host)
    const dispose = createSwipePicker(dialog, {
      first: {
        step: {
          label: 'State 1 · action',
          selected: 1,
          choices: [
            { label: 'Nothing (wait)' },
            { label: 'Build units' },
            { label: 'Attack move' },
            { label: 'Repair' },
            { label: 'Sell' }
          ]
        }
      },
      advance: (stage, choice) => {
        advanced.push(choice.label)
        return { step: { label: 'Next step', choices: [{ label: 'Only' }], selected: 0 } }
      },
      previous: () => null,
      show() {},
      finish: () => null,
      cancel() {}
    })
    const layer = dialog.querySelector('.swipe-picker')
    const panel = layer.querySelector('.swipe-picker__panel')
    const rows = panel.querySelector('.swipe-picker__rows')
    const buttons = [...panel.querySelectorAll('.swipe-picker__slot')]
    const base = layer.querySelector('.joystick-base')
    rects.set(layer, box(0, 0, 400, 800))
    rects.set(panel, box(200, 400, 160, 188))
    rects.set(rows, box(200, 438, 160, 120))
    rects.set(base, box(300, 600, 70, 70))
    buttons.forEach((button, index) => rects.set(button, box(200, 438 + index * 30, 160, 30)))
    document.elementFromPoint = (x, y) => {
      const bank = layer.querySelector('.swipe-picker__bank')
      expect(bank.style.pointerEvents).toBe('auto')
      return buttons.find(button => {
        const rect = button.getBoundingClientRect()
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
      }) || null
    }
    return { dispose, layer, base }
  }

  function pointer(type, x, y) {
    return new window.PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, button: 0, pointerType: 'touch'
    })
  }

  it('[U07435] moves the finger onto the next row and taps through the same button', () => {
    const advanced = []
    const { dispose, layer, base } = mountPicker(advanced)
    const finger = layer.querySelector('.swipe-picker__finger')
    expect(finger.classList.contains('is-visible')).toBe(false)
    base.dispatchEvent(pointer('pointerdown', 335, 635))
    expect(finger.classList.contains('is-visible')).toBe(true)
    expect(finger.classList.contains('is-pressed')).toBe(true)
    expect(layer.querySelector('[aria-current="true"]').textContent).toBe('Build units')
    const parked = Number.parseFloat(finger.style.top)
    base.dispatchEvent(pointer('pointermove', 335, 642))
    flush(1000)
    flush(1300)
    expect(Number.parseFloat(finger.style.top)).toBe(parked)
    base.dispatchEvent(pointer('pointermove', 335, 670))
    for (let step = 0; step < 5; step += 1) flush(1350 + step * 50)
    expect(Number.parseFloat(finger.style.top) - parked).toBeCloseTo(40)
    expect(layer.querySelector('[aria-current="true"]').textContent).toBe('Attack move')
    expect(advanced).toEqual([])
    base.dispatchEvent(pointer('pointerup', 335, 670))
    expect(finger.classList.contains('is-pressed')).toBe(false)
    expect(advanced).toEqual([])
    dispose()
  })

  it('[U07436] selects the row under the finger when the stick is tapped', () => {
    const advanced = []
    const { layer, base } = mountPicker(advanced)
    base.dispatchEvent(pointer('pointerdown', 335, 635))
    base.dispatchEvent(pointer('pointerup', 335, 635))
    expect(advanced).toEqual(['Build units'])
    expect(layer.querySelector('.swipe-picker__panel').getAttribute('aria-label')).toBe('Next step')
  })
})

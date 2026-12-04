import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSwipePicker } from '../../src/ui/policies/swipePicker.js'

function box(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height }
}

function mountPicker(finishing = false) {
  const host = document.createElement('div')
  host.className = 'automation-phone'
  const dialog = document.createElement('div')
  host.append(dialog)
  document.body.append(host)
  const advance = vi.fn(() => ({ step: { label: 'Next step', choices: [{ label: 'Only' }] } }))
  const finish = vi.fn(() => null)
  const dispose = createSwipePicker(dialog, {
    first: finishing ? { step: null } : { step: { label: 'Action', choices: [{ label: 'Wait' }, { label: 'Build' }] } },
    advance,
    previous: () => null,
    show() {},
    finish,
    cancel() {}
  })
  const bank = dialog.querySelector('.swipe-picker__dock > .swipe-picker__bank')
  const mini = dialog.querySelector('.swipe-picker__mini')
  const panel = bank.querySelector('.swipe-picker__panel')
  const build = panel.querySelector('[data-row="1"]')
  const wait = panel.querySelector('[data-row="0"]')
  bank.getBoundingClientRect = () => box(40, 100, 320, 200)
  mini.getBoundingClientRect = () => box(200, 320, 160, 100)
  panel.getBoundingClientRect = () => box(200, 100, 160, 200)
  panel.querySelector('.swipe-picker__rows').getBoundingClientRect = () => box(200, 140, 160, 128)
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: vi.fn((x, y) => x < 200 ? bank : y < 172 ? wait : build)
  })
  return { dispose, bank, mini, advance, finish, finger: dialog.querySelector('.swipe-picker__finger') }
}

function touch(surface, type, x, y) {
  surface.dispatchEvent(new window.PointerEvent(`pointer${type}`, {
    bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, button: 0, pointerType: 'touch'
  }))
}

describe('Swipe to Code thumb lists', () => {
  afterEach(() => {
    delete document.elementFromPoint
    document.body.replaceChildren()
  })

  it('[U07461] finishes when a dragged thumb releases on Finish, but not on cancellation', () => {
    const { dispose, mini, finish } = mountPicker(true)
    touch(mini, 'down', 320, 364)
    touch(mini, 'move', 320, 346)
    touch(mini, 'cancel', 320, 346)
    expect(finish).not.toHaveBeenCalled()
    touch(mini, 'down', 320, 364)
    touch(mini, 'move', 320, 346)
    touch(mini, 'up', 320, 346)
    expect(finish).toHaveBeenCalledOnce()
    dispose()
  })

  it('[U07435] mirrors the highlight immediately as the thumb moves over the mini list', () => {
    const { dispose, bank, mini, finger, advance } = mountPicker()
    touch(mini, 'down', 320, 346)
    touch(mini, 'move', 320, 364)
    expect(document.elementFromPoint).toHaveBeenLastCalledWith(280, 188)
    expect(finger.classList.contains('is-pressed')).toBe(true)
    expect(finger.style.transform).toBe('translate(280px, 188px)')
    expect(bank.querySelector('[aria-current="true"]').textContent).toBe('Build')
    expect(mini.querySelector('[aria-current="true"]').textContent).toBe('Build')
    touch(mini, 'up', 320, 364)
    expect(finger.classList.contains('is-pressed')).toBe(false)
    expect(advance).not.toHaveBeenCalled()
    dispose()
  })

  it('[U07436] selects the row under a thumb tap and ignores cancelled contact', () => {
    const { dispose, bank, mini, advance } = mountPicker()
    touch(mini, 'down', 320, 364)
    touch(mini, 'cancel', 320, 364)
    expect(advance).not.toHaveBeenCalled()
    touch(mini, 'down', 320, 364)
    touch(mini, 'up', 320, 364)
    expect(advance).toHaveBeenCalledExactlyOnceWith(expect.anything(), { label: 'Build' })
    expect(bank.querySelector('h3').textContent).toBe('Next step')
    expect(mini.querySelector('h3').textContent).toBe('Next step')
    dispose()
  })
})

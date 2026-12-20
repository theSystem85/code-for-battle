import { afterEach, describe, expect, it } from 'vitest'
import {
  closeCheatPlaceholderPicker,
  openCheatPlaceholderPicker,
  renderCheatInputMirror
} from '../../src/input/cheatPlaceholderPicker.js'

describe('cheat placeholder picker', () => {
  afterEach(() => {
    closeCheatPlaceholderPicker({ restoreFocus: false })
    document.body.innerHTML = ''
  })

  it('[U07458] filters the real unit list and selects the active value with Enter', () => {
    document.body.innerHTML = '<input id="cheat-input"><div id="cheat-input-mirror"></div>'
    const input = document.getElementById('cheat-input')
    const mirror = document.getElementById('cheat-input-mirror')
    input.value = '[type]'
    renderCheatInputMirror(mirror, input.value)
    const token = mirror.querySelector('.cheat-token')
    let replaced = null
    openCheatPlaceholderPicker({
      input,
      mirror,
      index: 0,
      anchor: token,
      onReplace: (_index, value) => {
        replaced = value
      }
    })

    const search = document.querySelector('.cheat-picker__search')
    expect(search).toBeTruthy()
    expect(document.activeElement).toBe(search)
    search.value = 'apa'
    search.dispatchEvent(new window.Event('input', { bubbles: true }))
    const options = [...document.querySelectorAll('.cheat-picker__option')].map(button => button.dataset.value)
    expect(options).toContain('apache')
    expect(options.some(value => value.includes('tank'))).toBe(false)

    search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    const filtered = [...document.querySelectorAll('.cheat-picker__option')]
    expect(replaced).toBe(filtered[1]?.dataset.value || filtered[0]?.dataset.value)

    document.body.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, clientX: 40, clientY: 40 }))
    expect(document.querySelector('.cheat-picker')).toBeNull()
  })

  it('[U07459] rejects an invalid custom number and accepts a valid one', () => {
    document.body.innerHTML = '<input id="cheat-input"><div id="cheat-input-mirror"></div>'
    const input = document.getElementById('cheat-input')
    const mirror = document.getElementById('cheat-input-mirror')
    input.value = 'give [amount]'
    renderCheatInputMirror(mirror, input.value)
    let replaced = null
    openCheatPlaceholderPicker({
      input,
      mirror,
      index: 0,
      anchor: mirror.querySelector('.cheat-token'),
      onReplace: (_index, value) => {
        replaced = value
      }
    })

    const custom = document.querySelector('.cheat-picker__free input')
    const form = document.querySelector('.cheat-picker__free')
    custom.value = 'lots'
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
    expect(replaced).toBeNull()
    expect(custom.getAttribute('aria-invalid')).toBe('true')

    custom.value = '10000'
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
    expect(replaced).toBe('10000')
  })
})

import './swipePicker.css'
import { UNIT_PICKER_SCROLL_SPEED } from '../../config.js'
import { pointerScrollRate } from '../pointerScroll.js'
import { h } from './policyDom.js'

// IMP-38742fb963cc4ad7b48ecf8f51274e98 keeps the panels and summary in one dock.
const ROWS = 5
const MIDDLE = 2
const DWELL_MS = 500
const BACK = { label: 'Back', back: true }
const FINISH = { label: 'Finish', finish: true }
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

export function createSwipePicker(dialog, { first, advance, previous, show, finish, cancel, pickField }) {
  const status = h('span', { class: 'swipe-picker__status', role: 'status' })
  const toolbar = h('div', { class: 'swipe-picker__toolbar' },
    h('button', { class: 'policy-btn', type: 'button', text: 'Done', onClick: () => complete() }),
    pickField && h('button', { class: 'policy-btn', type: 'button', text: 'Start at field…', onClick: pickField }),
    h('button', { class: 'policy-btn', type: 'button', text: 'Cancel swipe', onClick: cancel }), status)
  const summary = h('section', { class: 'swipe-summary swipe-picker__summary', 'aria-label': 'Current swipe selections' })
  const bank = h('div', { class: 'swipe-picker__bank' })
  const dock = h('div', { class: 'swipe-picker__dock' }, toolbar, summary, bank)
  const layer = h('div', { class: 'swipe-picker', role: 'group', 'aria-label': 'Swipe to Code' }, dock)
  dialog.append(layer)

  let active
  let preview
  let dwellTimer
  let frame
  let lastFrame
  let rate = 0
  let pointer
  let touch
  let coasting = 0
  const history = []
  const nextByStage = new WeakMap()

  function stopScroll() {
    cancelAnimationFrame(frame)
    frame = 0
    rate = 0
    coasting = 0
  }

  function discardPreview() {
    clearTimeout(dwellTimer)
    preview?.panel.remove()
    preview = null
  }

  function forward(stage, choice) {
    if (choice.finish) return stage
    if (stage.step.numeric) return advance(stage, choice)
    let choices = nextByStage.get(stage)
    if (!choices) {
      choices = new Map()
      nextByStage.set(stage, choices)
    }
    const key = choice.skip ? 'continue' : choice.newState ? 'new state' : choice.value
    if (!choices.has(key)) choices.set(key, advance(stage, choice))
    return choices.get(key)
  }

  function makePanel(stage, side, row = MIDDLE, inherited = false) {
    const step = stage.step
    const options = (step?.choices || (step ? [] : [FINISH])).map(choice => (
      choice.skip && !forward(stage, choice).step ? { ...choice, label: 'Finish' } : choice
    ))
    const choices = [...options, BACK]
    const numeric = step?.numeric
    const max = Math.max(0, choices.length - 2)
    const index = inherited && !numeric
      ? Math.round(max * row / (ROWS - 1))
      : clamp(step?.selected ?? 0, 0, max)
    const panel = h('section', {
      class: `swipe-picker__panel swipe-picker__panel--${side}`,
      'aria-label': step?.label || 'Finish Swipe to Code',
      tabindex: 0
    })
    const title = step?.label || 'Apply automation draft'
    const measure = h('div', { class: 'swipe-picker__measure', 'aria-hidden': 'true' },
      (numeric ? ['▲ Increase', '▼ Decrease', String(numeric.min), String(numeric.max), 'Back'] : choices.map(choice => choice.label))
        .map(text => h('span', { text })))
    panel.append(h('h3', { text: title, title }), measure)
    const buttons = Array.from({ length: ROWS }, (_, row) => h('button', {
      type: 'button', class: 'swipe-picker__slot', dataset: { row }, onClick: () => chooseRow(row, true)
    }))
    const rows = h('div', { class: 'swipe-picker__rows' },
      buttons.map(button => h('div', { class: 'swipe-picker__row' }, button)))
    panel.append(rows)
    return { stage, side, choices, numeric, value: numeric?.value, row: numeric ? MIDDLE : row,
      offset: index - row, panel, rows, buttons }
  }

  function choiceAt(panel, row) {
    if (panel.numeric) {
      if (row === ROWS - 1) return BACK
      if (row === 1) return { spin: 1, label: '▲ Increase', disabled: panel.value >= panel.numeric.max }
      if (row === 3) return { spin: -1, label: '▼ Decrease', disabled: panel.value <= panel.numeric.min }
      return row === MIDDLE ? { value: panel.value, label: String(panel.value) } : null
    }
    return panel.choices[Math.round(panel.offset) + row]
  }

  function selected(panel) {
    return choiceAt(panel, panel.numeric && panel.row !== ROWS - 1 ? MIDDLE : panel.row)
  }

  function paint(panel) {
    const selectedRow = panel.numeric && panel.row !== ROWS - 1 ? MIDDLE : panel.row
    panel.buttons.forEach((button, row) => {
      const choice = choiceAt(panel, row)
      button.hidden = !choice
      button.disabled = Boolean(choice?.disabled)
      const label = choice?.label || ''
      if (button.textContent !== label) button.textContent = label
      button.title = label
      button.tabIndex = row === selectedRow ? 0 : -1
      if (row === selectedRow && choice) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    })
  }

  function complete() {
    const error = finish(active.stage)
    if (error) status.textContent = error
  }

  function replace(panel, { focus = false } = {}) {
    stopScroll()
    if (panel === preview) {
      clearTimeout(dwellTimer)
      preview = null
      panel.panel.classList.remove('is-preview')
      panel.panel.inert = false
    } else {
      discardPreview()
    }
    active?.panel.remove()
    active = panel
    if (!active.panel.isConnected) {
      bank.append(active.panel)
      paint(active)
    }
    if (focus) active.panel.focus({ preventScroll: true })
    status.textContent = ''
    show(active.stage, summary)
  }

  function nextStage(choice) {
    return choice.back ? history.at(-1) || previous(active.stage) : forward(active.stage, choice)
  }

  function arm(row) {
    discardPreview()
    const choice = selected(active)
    if (!choice || choice.disabled) return
    dwellTimer = setTimeout(() => {
      const next = nextStage(choice)
      const side = active.side === 'left' ? 'right' : 'left'
      const terminal = choice.back ? !next : !next.step
      if (terminal) {
        const panel = h('div', { class: `swipe-picker__landing swipe-picker__panel--${side}`,
          text: choice.back ? 'Swipe here to exit' : 'Swipe here to finish' })
        preview = { panel, rows: panel }
      } else {
        preview = makePanel(next, side, row, true)
        preview.panel.classList.add('is-preview')
        preview.panel.inert = true
        paint(preview)
      }
      preview.choice = choice
      preview.next = next
      preview.terminal = terminal
      bank.append(preview.panel)
    }, DWELL_MS)
  }

  function confirm(choice, next, focus, incoming) {
    if (!choice || choice.disabled) return
    if (choice.back) {
      if (!next) { cancel(); return }
      history.pop()
    } else {
      if (choice.finish || !next.step) {
        const error = finish(next)
        if (error) status.textContent = error
        discardPreview()
        return
      }
      history.push(active.stage)
    }
    const side = active.side === 'left' ? 'right' : 'left'
    replace(incoming || makePanel(next, side), { focus })
  }

  function spin(direction) {
    const { numeric, value } = active
    const next = Number(clamp(value + direction * numeric.step, numeric.min, numeric.max).toPrecision(12))
    if (next === value) return false
    active.value = next
    return true
  }

  function chooseRow(row, focus) {
    const choice = choiceAt(active, row)
    if (!choice || choice.disabled) return
    if (choice.spin) {
      if (spin(choice.spin)) paint(active)
      active.panel.focus({ preventScroll: true })
      return
    }
    confirm(choice, nextStage(choice), focus)
  }

  function aim(row) {
    if (row === active.row) return
    active.row = row
    paint(active)
    arm(row)
  }

  function animate(now) {
    const seconds = Math.min(0.05, (now - lastFrame) / 1000)
    lastFrame = now
    let changed = false
    if (active.numeric) {
      coasting += rate * seconds
      if (Math.abs(coasting) >= 1) {
        const direction = Math.sign(coasting)
        changed = spin(direction)
        if (!changed) rate = 0
        coasting -= direction
      }
    } else {
      const offset = active.offset
      const limit = rate > 0 ? active.choices.length - ROWS : 0
      if (rate > 0 ? offset < limit : offset > limit) {
        active.offset = rate > 0 ? Math.min(offset + rate * seconds, limit) : Math.max(offset + rate * seconds, limit)
        changed = Math.round(offset) !== Math.round(active.offset)
      } else {
        rate = 0
      }
    }
    if (changed) {
      paint(active)
      arm(active.row)
    }
    frame = rate ? requestAnimationFrame(animate) : 0
  }

  function track(event) {
    if (touch && event.pointerId !== touch.id) return
    if (event.pointerType === 'touch' && !touch) return
    const { clientX: x, clientY: y } = event
    if (touch && Math.hypot(x - touch.x, y - touch.y) > 8) touch.moved = true
    if (preview) {
      const bounds = preview.panel.getBoundingClientRect()
      const movingAcross = pointer && (active.side === 'left' ? x > pointer.x : x < pointer.x)
      // The panel slots share their vertical position across the dialog.
      const rows = preview.rows.getBoundingClientRect()
      if (movingAcross && x >= bounds.left && x <= bounds.right && y >= rows.top && y <= rows.bottom) {
        if (touch) touch.moved = true
        pointer = { x, y }
        confirm(preview.choice, preview.next, false, preview.terminal ? null : preview)
        if (layer.isConnected) arm(active.row)
        return
      }
    }
    const bounds = active.rows.getBoundingClientRect()
    const inside = x >= bounds.left && x <= bounds.right && bounds.height > 0
    if (!inside) {
      if (!preview) clearTimeout(dwellTimer)
      stopScroll()
      pointer = { x, y }
      return
    }
    const relative = (y - bounds.top) / bounds.height * 2 - 1
    const row = clamp(Math.floor((relative + 1) * ROWS / 2), 0, ROWS - 1)
    const incoming = !pointer || pointer.x < bounds.left || pointer.x > bounds.right
    const tracking = !active.numeric || row === ROWS - 1 || active.row === ROWS - 1
    if (tracking) aim(row)
    if (incoming) arm(row)
    if (active.numeric) {
      rate = row === 1 ? 1 + pointerScrollRate(-relative, 0, 8)
        : row === 3 ? -1 - pointerScrollRate(relative, 0, 8) : 0
    } else {
      rate = pointerScrollRate(relative, 0.62, UNIT_PICKER_SCROLL_SPEED)
    }
    if (!frame && rate) {
      lastFrame = performance.now()
      frame = requestAnimationFrame(animate)
    }
    pointer = { x, y }
  }

  layer.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || !event.isPrimary || !active.panel.contains(event.target)) return
    const row = event.target.closest('[data-row]')?.dataset.row
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, row: row == null ? null : Number(row), moved: false }
    layer.setPointerCapture?.(event.pointerId)
    track(event)
    arm(active.row)
  })
  layer.addEventListener('pointermove', event => {
    if (touch || bank.contains(event.target)) track(event)
    else if (pointer) {
      stopScroll()
      discardPreview()
      pointer = null
    }
  })
  layer.addEventListener('pointerleave', () => {
    if (touch) return
    stopScroll()
    discardPreview()
    pointer = null
  })
  layer.addEventListener('contextmenu', event => event.preventDefault())
  layer.addEventListener('pointerup', event => {
    if (touch?.id !== event.pointerId) return
    const { moved, row } = touch
    touch = null
    pointer = null
    stopScroll()
    discardPreview()
    if (!moved && row != null) chooseRow(row, false)
  })
  for (const type of ['pointercancel', 'lostpointercapture']) {
    layer.addEventListener(type, event => {
      if (touch?.id !== event.pointerId) return
      touch = null
      pointer = null
      stopScroll()
      discardPreview()
    })
  }
  layer.addEventListener('wheel', event => {
    if (!active.panel.contains(event.target)) return
    event.preventDefault()
    if (!event.deltaY) return
    const direction = Math.sign(event.deltaY)
    if (active.numeric) spin(direction)
    else {
      const index = clamp(Math.round(active.offset) + active.row + direction, 0, active.choices.length - 1)
      active.offset = index - active.row
    }
    paint(active)
    arm(active.row)
  }, { passive: false })
  layer.addEventListener('keydown', event => {
    if (!active.panel.contains(event.target)) return
    const forward = active.side === 'left' ? 'ArrowRight' : 'ArrowLeft'
    if (![forward, 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'Backspace'].includes(event.key)) return
    event.preventDefault()
    if (event.key === 'Backspace') { confirm(BACK, nextStage(BACK), true); return }
    const row = event.target.closest('[data-row]')?.dataset.row
    if (event.key === forward || event.key === 'Enter' || event.key === ' ') {
      chooseRow(row == null ? active.row : Number(row), true)
      return
    }
    const direction = event.key === 'ArrowUp' ? -1 : 1
    if (active.numeric) spin(-direction)
    else {
      const index = clamp(Math.round(active.offset) + active.row + direction, 0, active.choices.length - 1)
      active.offset = index - active.row
    }
    paint(active)
    active.panel.focus({ preventScroll: true })
    arm(active.row)
  })

  const firstSide = dialog.closest('.automation-phone') ? 'right' : 'left'
  replace(makePanel(first, firstSide), { focus: true })
  return () => {
    stopScroll()
    discardPreview()
    layer.remove()
  }
}

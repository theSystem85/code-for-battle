import './swipePicker.css'
import { UNIT_PICKER_SCROLL_SPEED } from '../../config.js'
import { pointerScrollRate } from '../pointerScroll.js'
import { h } from './policyDom.js'

const ROWS = 5
const MIDDLE = 2
const DWELL_MS = 500
const BACK = { label: 'Back', back: true }
const FINISH = { label: 'Finish', finish: true }
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

export function createSwipePicker(dialog, { first, advance, show, finish, cancel, pickField }) {
  const status = h('span', { class: 'swipe-picker__status', role: 'status' })
  const toolbar = h('div', { class: 'swipe-picker__toolbar' },
    h('button', { class: 'policy-btn', type: 'button', text: 'Done', onClick: () => complete() }),
    pickField && h('button', { class: 'policy-btn', type: 'button', text: 'Start at field…', onClick: pickField }),
    h('button', { class: 'policy-btn', type: 'button', text: 'Cancel swipe', onClick: cancel }),
    h('span', { class: 'swipe-picker__hint', text: 'Hold a choice to preview. Swipe across to select.' }), status)
  const layer = h('div', { class: 'swipe-picker', role: 'group', 'aria-label': 'Swipe to Code' }, toolbar)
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

  function makePanel(stage, side, row = MIDDLE, inherited = false) {
    const step = stage.step
    const choices = [...(step?.choices || (step ? [] : [FINISH])), BACK]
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
    panel.append(h('h3', { text: step?.label || 'Swipe to Code complete' }))
    const rows = h('div', { class: 'swipe-picker__rows' })
    panel.append(rows)
    return { stage, side, choices, numeric, value: numeric?.value, row: numeric ? MIDDLE : row,
      offset: index - row, index, panel, rows }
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
    panel.rows.replaceChildren(...Array.from({ length: ROWS }, (_, row) => {
      const choice = choiceAt(panel, row)
      if (!choice) return h('div', { class: 'swipe-picker__slot' })
      return h('button', {
        type: 'button', class: 'swipe-picker__slot', text: choice.label, title: choice.label,
        disabled: choice.disabled,
        tabindex: row === selectedRow ? 0 : -1,
        'aria-current': row === selectedRow ? 'true' : null,
        dataset: { row },
        onClick: () => chooseRow(row, true)
      })
    }))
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
      layer.append(active.panel)
      paint(active)
    }
    if (focus) active.panel.focus({ preventScroll: true })
    status.textContent = ''
    show(active.stage)
  }

  function nextStage(choice) {
    if (choice.back) return history.at(-1)
    if (choice.finish) return null
    return advance(active.stage, choice)
  }

  function arm(row) {
    discardPreview()
    const choice = selected(active)
    if (!choice || choice.disabled) return
    dwellTimer = setTimeout(() => {
      const next = nextStage(choice)
      const stage = next || { step: { label: choice.back ? 'Leave Swipe to Code' : 'Apply automation draft', choices: [choice] } }
      const side = active.side === 'left' ? 'right' : 'left'
      preview = makePanel(stage, side, row, Boolean(next))
      preview.choice = choice
      preview.next = next
      preview.panel.classList.add('is-preview')
      preview.panel.inert = true
      paint(preview)
      layer.append(preview.panel)
    }, DWELL_MS)
  }

  function confirm(choice, next, focus, incoming) {
    if (!choice || choice.disabled) return
    if (choice.finish) { complete(); return }
    if (choice.back) {
      if (!next) { cancel(); return }
      history.pop()
    } else {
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
        confirm(preview.choice, preview.next, false, preview.next ? preview : null)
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
  layer.addEventListener('pointermove', track)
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

  replace(makePanel(first, 'left'), { focus: true })
  return () => {
    stopScroll()
    discardPreview()
    layer.remove()
  }
}

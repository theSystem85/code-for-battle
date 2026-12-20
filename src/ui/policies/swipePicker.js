import './swipePicker.css'
import { SWIPE_MINI_LIST_SCALE, UNIT_PICKER_SCROLL_SPEED } from '../../config.js'
import { pointerScrollRate } from '../pointerScroll.js'
import { h } from './policyDom.js'

// IMP-38742fb963cc4ad7b48ecf8f51274e98 keeps the panels and summary in one dock.
const OPTION_ROWS = 4
const MIDDLE = 2
const DWELL_MS = 500
const TAP_SLOP = 8
const FINGER_IDLE_MS = 700
const BACK = { label: 'Back', back: true }
const EXIT = { label: 'Exit', back: true }
const FINISH = { label: 'Finish', finish: true }
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

export function createSwipePicker(dialog, { first, advance, previous, show, finish, cancel, pickField }) {
  const hasMiniLists = Boolean(dialog.closest('.automation-phone') || window.matchMedia?.('(pointer: coarse)').matches)
  const status = h('span', { class: 'swipe-picker__status', role: 'status' })
  const toolbar = h('div', { class: 'swipe-picker__toolbar' },
    h('button', { class: 'policy-btn', type: 'button', text: 'Done', onClick: () => complete() }),
    pickField && h('button', { class: 'policy-btn', type: 'button', text: 'Start at field…', onClick: pickField }),
    h('button', { class: 'policy-btn', type: 'button', text: 'Cancel swipe', onClick: cancel }), status)
  const summary = h('section', { class: 'swipe-summary swipe-picker__summary', 'aria-label': 'Current swipe selections' })
  const bank = h('div', { class: 'swipe-picker__bank' })
  const miniBank = hasMiniLists && h('div', { class: 'swipe-picker__bank swipe-picker__mini-bank', inert: true })
  const mini = hasMiniLists && h('div', { class: 'swipe-picker__mini', 'aria-hidden': 'true' }, miniBank)
  const finger = hasMiniLists && h('div', { class: 'swipe-picker__finger', 'aria-hidden': 'true' })
  const dock = h('div', { class: 'swipe-picker__dock' }, toolbar, summary, bank, mini)
  const layer = h('div', { class: `swipe-picker${hasMiniLists ? ' swipe-picker--mini' : ''}`, role: 'group', 'aria-label': 'Swipe to Code' }, dock, finger)
  if (mini) layer.style.setProperty('--swipe-mini-scale', SWIPE_MINI_LIST_SCALE)
  dialog.append(layer)

  let active
  let preview
  let dwellTimer
  let frame = 0
  let lastFrame
  let rate = 0
  let steps = 0
  let pointer
  let gesture
  let fingerTimer
  const history = []
  const nextByStage = new WeakMap()

  function stopScroll() {
    cancelAnimationFrame(frame)
    frame = 0
    rate = 0
    steps = 0
  }

  function discardPreview() {
    clearTimeout(dwellTimer)
    if (preview?.panel) removePanel(preview.panel)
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
    if (!choices.has(choice)) choices.set(choice, advance(stage, choice))
    return choices.get(choice)
  }

  function makePanel(stage, side, hasHistory, inheritedRow = MIDDLE) {
    const step = stage.step
    const options = step?.choices || (step ? [] : [FINISH])
    const choices = options.map(choice => (
      choice.skip && !forward(stage, choice).step ? { label: 'Finish', source: choice } : choice
    ))
    const backStage = hasHistory ? null : previous(stage)
    const back = hasHistory || backStage ? BACK : EXIT
    const numeric = step?.numeric
    const index = clamp(step?.selected ?? 0, 0, Math.max(0, choices.length - 1))
    const offset = clamp(index - inheritedRow, 0, Math.max(0, choices.length - OPTION_ROWS))
    const panel = h('section', {
      class: `swipe-picker__panel swipe-picker__panel--${side}`,
      'aria-label': step?.label || 'Apply automation draft', tabindex: 0
    })
    const labels = numeric ? ['▲ Increase', '▼ Decrease', String(numeric.min), String(numeric.max)] : choices.map(choice => choice.label)
    const measure = h('div', { class: 'swipe-picker__measure', 'aria-hidden': 'true' },
      [...labels, back.label].map(text => h('span', { text })))
    const buttons = Array.from({ length: OPTION_ROWS + 1 }, (_, row) => h('button', {
      type: 'button', class: 'swipe-picker__slot', dataset: { row }, onClick: () => chooseRow(row, true)
    }))
    const rows = h('div', { class: 'swipe-picker__rows' }, buttons.slice(0, OPTION_ROWS)
      .map(button => h('div', { class: 'swipe-picker__row' }, button)))
    panel.append(h('h3', { text: step?.label || 'Apply automation draft' }), measure, rows,
      h('div', { class: 'swipe-picker__navigation' }, buttons.at(-1)))
    const mirror = miniBank ? panel.cloneNode(true) : null
    mirror?.removeAttribute('tabindex')
    return { stage, side, choices, numeric, value: numeric?.value, index, offset, back, backStage, panel, rows, buttons, mirror,
      mirrorButtons: mirror?.querySelectorAll('[data-row]') }
  }

  function addPanel(panel) {
    bank.append(panel.panel)
    if (panel.mirror) miniBank.append(panel.mirror)
  }

  function removePanel(panel) {
    panel.panel.remove()
    panel.mirror?.remove()
  }

  function setPreview(panel, isPreview) {
    panel.panel.classList.toggle('is-preview', isPreview)
    panel.panel.inert = isPreview
    panel.mirror?.classList.toggle('is-preview', isPreview)
  }

  function choiceAt(panel, row) {
    if (row === OPTION_ROWS) return panel.back
    if (panel.numeric) {
      if (row === 1) return { spin: 1, label: '▲ Increase', disabled: panel.value >= panel.numeric.max }
      if (row === 3) return { spin: -1, label: '▼ Decrease', disabled: panel.value <= panel.numeric.min }
      return row === MIDDLE ? { value: panel.value, label: String(panel.value) } : null
    }
    return panel.choices[panel.offset + row]
  }

  function selectedRow(panel) {
    if (panel.numeric) return panel.index === OPTION_ROWS ? OPTION_ROWS : MIDDLE
    return panel.index === panel.choices.length ? OPTION_ROWS : panel.index - panel.offset
  }

  function paint(panel) {
    const rowIndex = panel === active ? selectedRow(panel) : -1
    function paintButton(button, row, choice, isMirror = false) {
      button.hidden = !choice
      button.disabled = Boolean(choice?.disabled)
      const label = choice?.label || ''
      if (button.textContent !== label) button.textContent = label
      button.tabIndex = !isMirror && (row === rowIndex || (row === OPTION_ROWS && panel === active)) ? 0 : -1
      if (row === rowIndex && choice) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    }
    panel.buttons.forEach((button, row) => {
      const choice = choiceAt(panel, row)
      paintButton(button, row, choice)
      if (panel.mirrorButtons) paintButton(panel.mirrorButtons[row], row, choice, true)
    })
  }

  function complete(stage = active.stage) {
    const error = finish(stage)
    if (error) status.textContent = error
  }

  function replace(panel, focus) {
    const keepListFocus = active?.panel.contains(dialog.ownerDocument.activeElement)
    stopScroll()
    if (panel === preview?.panel) {
      clearTimeout(dwellTimer)
      preview = null
      setPreview(panel, false)
    } else {
      discardPreview()
    }
    if (active) removePanel(active)
    active = panel
    if (!active.panel.isConnected) addPanel(active)
    paint(active)
    if (focus || keepListFocus) active.panel.focus({ preventScroll: true })
    status.textContent = ''
    show(active.stage, summary)
  }

  function nextStage(choice) {
    return choice.back ? history.at(-1) || active.backStage : forward(active.stage, choice.source || choice)
  }

  function preparePreview(choice) {
    const next = nextStage(choice)
    const side = active.side === 'left' ? 'right' : 'left'
    const hasHistory = !choice.back || history.length > 1
    const panel = next?.step && !choice.finish ? makePanel(next, side, hasHistory, selectedRow(active)) : null
    return { choice, next, panel }
  }

  function arm() {
    discardPreview()
    const choice = choiceAt(active, selectedRow(active))
    if (!choice) return
    dwellTimer = setTimeout(() => {
      preview = preparePreview(choice)
      if (!preview.panel) return
      setPreview(preview.panel, true)
      paint(preview.panel)
      addPanel(preview.panel)
    }, DWELL_MS)
  }

  function confirm(choice, focus, pending) {
    if (!choice || choice.disabled) return
    const next = pending ? pending.next : nextStage(choice)
    if (choice.back) {
      if (!next) { cancel(); return }
      history.pop()
    } else {
      if (choice.finish || !next.step) {
        stopScroll()
        discardPreview()
        complete(next)
        return
      }
      history.push(active.stage)
    }
    const side = active.side === 'left' ? 'right' : 'left'
    replace(pending?.panel || makePanel(next, side, Boolean(history.length)), focus)
  }

  function spin(direction) {
    const { numeric, value } = active
    const next = Number(clamp(value + direction * numeric.step, numeric.min, numeric.max).toPrecision(12))
    if (next === value) return false
    active.value = next
    active.index = MIDDLE
    return true
  }

  function chooseRow(row, focus) {
    const choice = choiceAt(active, row)
    if (!choice || choice.disabled) return
    if (choice.spin) {
      if (spin(choice.spin)) paint(active)
      active.panel.focus({ preventScroll: true })
    } else {
      confirm(choice, focus)
    }
  }

  function moveSelection(direction) {
    if (active.numeric) return spin(-direction)
    const index = clamp(active.index + direction, 0, active.choices.length)
    if (index === active.index) return false
    active.index = index
    if (index < active.choices.length) active.offset = clamp(active.offset, index - OPTION_ROWS + 1, index)
    return true
  }

  function scrollAtPointer(direction) {
    if (active.numeric) return spin(direction)
    const offset = clamp(active.offset + direction, 0, Math.max(0, active.choices.length - OPTION_ROWS))
    if (offset === active.offset) return false
    active.index += offset - active.offset
    active.offset = offset
    return true
  }

  function animate(now) {
    steps += rate * Math.min(0.05, (now - lastFrame) / 1000)
    lastFrame = now
    let changed = false
    while (Math.abs(steps) >= 1) {
      const direction = Math.sign(steps)
      if (!scrollAtPointer(direction)) {
        stopScroll()
        break
      }
      changed = true
      steps -= direction
    }
    if (changed) {
      paint(active)
      arm()
    }
    frame = rate ? requestAnimationFrame(animate) : 0
  }

  function scroll(newRate) {
    if (!newRate) { stopScroll(); return }
    if (Math.sign(newRate) !== Math.sign(rate)) steps = 0
    rate = newRate
    if (!frame) {
      lastFrame = performance.now()
      frame = requestAnimationFrame(animate)
    }
  }

  function track(event, { commitSwipe = true, immediate = false } = {}) {
    const { clientX: x, clientY: y } = event
    const bounds = active.panel.getBoundingClientRect()
    const towardNext = pointer && (active.side === 'left' ? x > pointer.x && x >= bounds.right : x < pointer.x && x <= bounds.left)
    if (commitSwipe && towardNext && y >= active.rows.getBoundingClientRect().top && y <= bounds.bottom) {
      const choice = choiceAt(active, selectedRow(active))
      const pending = preview || (immediate && pointer.onRow && choice && preparePreview(choice))
      const destination = preview?.panel?.panel.getBoundingClientRect()
      if (pending && (!destination || x >= destination.left && x <= destination.right)) {
        pointer = { x, y }
        const lastPanel = active
        confirm(pending.choice, false, pending)
        if (layer.isConnected && active !== lastPanel) arm()
        return
      }
    }
    const row = active.panel.contains(event.target) ? Number(event.target.closest('[data-row]')?.dataset.row) : NaN
    if (Number.isNaN(row)) {
      if (!preview) clearTimeout(dwellTimer)
      stopScroll()
    } else {
      const index = row === OPTION_ROWS ? (active.numeric ? OPTION_ROWS : active.choices.length)
        : active.numeric ? MIDDLE : active.offset + row
      if (index !== active.index || !pointer) {
        active.index = index
        paint(active)
        arm()
      }
      const rows = active.rows.getBoundingClientRect()
      const relative = (y - rows.top) / rows.height * 2 - 1
      scroll(active.numeric
        ? row === 1 ? 1 + pointerScrollRate(-relative, 0, 8) : row === 3 ? -1 - pointerScrollRate(relative, 0, 8) : 0
        : row === OPTION_ROWS ? 0 : pointerScrollRate(relative, 0.62, UNIT_PICKER_SCROLL_SPEED))
    }
    pointer = { x, y, onRow: !Number.isNaN(row) }
  }

  function resetPointer() {
    stopScroll()
    discardPreview()
    pointer = null
  }

  function listPoint(event, surface) {
    const { clientX, clientY } = event
    const source = surface.getBoundingClientRect()
    if (clientX < source.left || clientX >= source.right || clientY < source.top || clientY >= source.bottom) return null
    if (surface === bank) return { x: clientX, y: clientY }
    const bounds = bank.getBoundingClientRect()
    return {
      x: bounds.left + (clientX - source.left) / source.width * bounds.width,
      y: bounds.top + (clientY - source.top) / source.height * bounds.height
    }
  }

  function trackGesture(event) {
    const point = listPoint(event, gesture.surface)
    if (!point) {
      resetPointer()
      if (gesture.surface === mini) finger.classList.remove('is-visible')
      return
    }
    const { x, y } = point
    const target = dialog.ownerDocument.elementFromPoint(x, y)
    if (gesture.surface === mini) {
      const origin = layer.getBoundingClientRect()
      finger.style.transform = `translate(${x - origin.left}px, ${y - origin.top}px)`
      finger.classList.add('is-visible', 'is-pressed')
    }
    track({ clientX: x, clientY: y, target }, { commitSwipe: gesture.moved, immediate: true })
  }

  function endGesture(event) {
    if (event.pointerId !== gesture?.id) return
    const { surface, moved } = gesture
    gesture = null
    resetPointer()
    if (surface === mini) {
      finger.classList.remove('is-pressed')
      fingerTimer = setTimeout(() => finger.classList.remove('is-visible'), FINGER_IDLE_MS)
    }
    if (event.type !== 'pointerup') return
    const point = listPoint(event, surface)
    if (!point) return
    const button = dialog.ownerDocument.elementFromPoint(point.x, point.y)?.closest('button[data-row]')
    if (button && active.panel.contains(button)) {
      const row = Number(button.dataset.row)
      const choice = choiceAt(active, row)
      if (!moved || choice?.finish || choice?.source?.skip) chooseRow(row, true)
    }
  }

  // IMP-ce38a88ea8564f479e9d077611eae70d: either surface drives the same list tracker.
  for (const surface of [bank, mini].filter(Boolean)) {
    surface.addEventListener('pointerdown', event => {
      if (gesture || event.button !== 0 || (surface === bank && event.pointerType === 'mouse')) return
      event.preventDefault()
      resetPointer()
      gesture = { id: event.pointerId, surface, x: event.clientX, y: event.clientY, moved: false }
      surface.setPointerCapture?.(event.pointerId)
      clearTimeout(fingerTimer)
      if (surface === bank) finger?.classList.remove('is-visible')
      trackGesture(event)
    })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(type, endGesture)
  }
  // BUG-832946a26a444e8fb263b178872e98a5
  layer.addEventListener('pointerover', event => {
    if (!gesture && event.pointerType === 'mouse' && active.panel.contains(event.target) &&
        event.target.closest('button[data-row]')) {
      if (!active.panel.contains(dialog.ownerDocument.activeElement)) active.panel.focus({ preventScroll: true })
      track(event, { commitSwipe: false })
    }
  })
  layer.addEventListener('pointermove', event => {
    if (gesture) {
      if (event.pointerId !== gesture.id) return
      gesture.moved ||= Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= TAP_SLOP
      trackGesture(event)
    } else if (event.pointerType === 'mouse' && !mini?.contains(event.target)) {
      track(event)
    }
  })
  layer.addEventListener('pointerleave', () => {
    if (!gesture) resetPointer()
  })
  layer.addEventListener('contextmenu', event => event.preventDefault())
  layer.addEventListener('wheel', event => {
    if (!active.panel.contains(event.target)) return
    event.preventDefault()
    if (!event.deltaY) return
    const direction = Math.sign(event.deltaY)
    if (active.numeric ? spin(direction) : moveSelection(direction)) paint(active)
    arm()
  }, { passive: false })
  layer.addEventListener('keydown', event => {
    if (event.key.startsWith('Arrow')) {
      event.stopPropagation()
      event.preventDefault()
    }
    if (!active.panel.contains(event.target)) return
    const forward = hasMiniLists || active.side === 'left' ? 'ArrowRight' : 'ArrowLeft'
    if (![forward, 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'Backspace'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    stopScroll()
    if (event.key === 'Backspace') { confirm(active.back, true); return }
    const row = event.target.closest('[data-row]')?.dataset.row
    if (event.key === forward || event.key === 'Enter' || event.key === ' ') {
      chooseRow(row == null ? selectedRow(active) : Number(row), true)
      return
    }
    if (moveSelection(event.key === 'ArrowUp' ? -1 : 1)) paint(active)
    active.panel.focus({ preventScroll: true })
    arm()
  })

  replace(makePanel(first, hasMiniLists ? 'right' : 'left', false), true)
  return () => {
    clearTimeout(fingerTimer)
    stopScroll()
    discardPreview()
    layer.remove()
  }
}

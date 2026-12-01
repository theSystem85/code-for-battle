import './swipePicker.css'
import { UNIT_PICKER_SCROLL_SPEED } from '../../config.js'
import { pointerScrollRate } from '../pointerScroll.js'
import { createVirtualJoystick, positionJoystickThumb, vectorFromJoystickCenter } from '../virtualJoystick.js'
import { h } from './policyDom.js'
import {
  SWIPE_FINGER_IDLE_MS,
  clampFingerCenter,
  deliverFingerContact,
  elementUnderFinger,
  moveFinger,
  stickDeflectionVelocity
} from './swipeFinger.js'

// IMP-38742fb963cc4ad7b48ecf8f51274e98 keeps the panels and summary in one dock.
const OPTION_ROWS = 4
const MIDDLE = 2
const DWELL_MS = 500
const BACK = { label: 'Back', back: true }
const EXIT = { label: 'Exit', back: true }
const FINISH = { label: 'Finish', finish: true }
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

export function createSwipePicker(dialog, { first, advance, previous, show, finish, cancel, pickField }) {
  const usesStick = Boolean(dialog.closest('.automation-phone') || window.matchMedia?.('(pointer: coarse)').matches)
  const status = h('span', { class: 'swipe-picker__status', role: 'status' })
  const toolbar = h('div', { class: 'swipe-picker__toolbar' },
    h('button', { class: 'policy-btn', type: 'button', text: 'Done', onClick: () => complete() }),
    pickField && h('button', { class: 'policy-btn', type: 'button', text: 'Start at field…', onClick: pickField }),
    h('button', { class: 'policy-btn', type: 'button', text: 'Cancel swipe', onClick: cancel }), status)
  const summary = h('section', { class: 'swipe-summary swipe-picker__summary', 'aria-label': 'Current swipe selections' })
  const bank = h('div', { class: 'swipe-picker__bank' })
  const dock = h('div', { class: 'swipe-picker__dock' }, toolbar, summary, bank)
  const layer = h('div', { class: `swipe-picker${usesStick ? ' swipe-picker--stick' : ''}`, role: 'group', 'aria-label': 'Swipe to Code' }, dock)
  dialog.append(layer)

  let active
  let preview
  let dwellTimer
  let frame = 0
  let lastFrame
  let rate = 0
  let steps = 0
  let pointer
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
    preview?.panel?.panel.remove()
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
    return { stage, side, choices, numeric, value: numeric?.value, index, offset, back, backStage, panel, rows, buttons }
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
    panel.buttons.forEach((button, row) => {
      const choice = choiceAt(panel, row)
      button.hidden = !choice
      button.disabled = Boolean(choice?.disabled)
      const label = choice?.label || ''
      if (button.textContent !== label) button.textContent = label
      button.tabIndex = row === rowIndex || (row === OPTION_ROWS && panel === active) ? 0 : -1
      if (row === rowIndex && choice) button.setAttribute('aria-current', 'true')
      else button.removeAttribute('aria-current')
    })
  }

  function complete(stage = active.stage) {
    const error = finish(stage)
    if (error) status.textContent = error
  }

  function replace(panel, focus) {
    stopScroll()
    if (panel === preview?.panel) {
      clearTimeout(dwellTimer)
      preview = null
      panel.panel.classList.remove('is-preview')
      panel.panel.inert = false
    } else {
      discardPreview()
    }
    active?.panel.remove()
    active = panel
    if (!active.panel.isConnected) bank.append(active.panel)
    paint(active)
    if (focus) active.panel.focus({ preventScroll: true })
    status.textContent = ''
    show(active.stage, summary)
  }

  function nextStage(choice) {
    return choice.back ? history.at(-1) || active.backStage : forward(active.stage, choice.source || choice)
  }

  function arm() {
    discardPreview()
    const choice = choiceAt(active, selectedRow(active))
    if (!choice) return
    dwellTimer = setTimeout(() => {
      const next = nextStage(choice)
      const side = active.side === 'left' ? 'right' : 'left'
      const hasHistory = !choice.back || history.length > 1
      const panel = next?.step && !choice.finish ? makePanel(next, side, hasHistory, selectedRow(active)) : null
      preview = { choice, next, panel }
      if (!panel) return
      panel.panel.classList.add('is-preview')
      panel.panel.inert = true
      paint(panel)
      bank.append(panel.panel)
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

  function track(event, { commitSwipe = true } = {}) {
    const { clientX: x, clientY: y } = event
    const bounds = active.panel.getBoundingClientRect()
    const towardNext = pointer && (active.side === 'left' ? x > pointer.x && x >= bounds.right : x < pointer.x && x <= bounds.left)
    if (commitSwipe && preview && towardNext && y >= active.rows.getBoundingClientRect().top && y <= bounds.bottom) {
      const destination = preview.panel?.panel.getBoundingClientRect()
      if (!destination || x >= destination.left && x <= destination.right) {
        pointer = { x, y }
        const lastPanel = active
        confirm(preview.choice, false, preview)
        if (active !== lastPanel) arm()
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
    pointer = { x, y }
  }

  function mountStick() {
    const { base, thumb } = createVirtualJoystick(dialog.ownerDocument)
    const stick = h('div', {
      class: 'swipe-picker__stick', role: 'group',
      'aria-label': 'Swipe finger stick. Deflect to move the finger. Release without moving to select. Move into the next list to swipe.'
    }, base)
    const fingerEl = h('div', { class: 'swipe-picker__finger', 'aria-hidden': 'true' })
    layer.append(stick, fingerEl)
    let pointerId = null
    let nx = 0
    let ny = 0
    let finger = null
    let moved = false
    let loop = 0
    let lastTime = 0
    let idleTimer = 0

    function renderFinger() {
      const origin = layer.getBoundingClientRect()
      fingerEl.style.left = `${finger.x - origin.left}px`
      fingerEl.style.top = `${finger.y - origin.top}px`
    }

    function ensureFinger() {
      if (finger && fingerEl.classList.contains('is-visible')) return
      const button = active.buttons[selectedRow(active)]
      const rect = button && !button.hidden ? button.getBoundingClientRect() : active.panel.getBoundingClientRect()
      finger = clampFingerCenter(rect.left + rect.width / 2, rect.top + rect.height / 2, layer.getBoundingClientRect())
    }

    function followFinger() {
      if (!finger) return
      const hit = elementUnderFinger(dialog.ownerDocument, finger.x, finger.y, bank)
      if (!hit || stick.contains(hit)) {
        track({ clientX: finger.x, clientY: finger.y, target: layer }, { commitSwipe: true })
        return
      }
      deliverFingerContact(hit, 'drag', finger, { track, activate() {} })
    }

    function tapFinger() {
      if (!finger) return
      const hit = elementUnderFinger(dialog.ownerDocument, finger.x, finger.y, bank)
      if (!hit || !fingerEl.isConnected || stick.contains(hit)) return
      deliverFingerContact(hit, 'tap', finger, {
        track() {},
        activate: button => { if (layer.contains(button)) button.click() }
      })
    }

    function readDeflection(event) {
      const { dx, dy, radius, normalizedX, normalizedY } = vectorFromJoystickCenter(
        base.getBoundingClientRect(), event.clientX, event.clientY)
      nx = normalizedX
      ny = normalizedY
      const velocity = stickDeflectionVelocity(normalizedX, normalizedY)
      if (velocity.x || velocity.y) moved = true
      positionJoystickThumb(thumb, dx, dy, radius, Boolean(velocity.x || velocity.y))
    }

    function onFrame(now) {
      const dt = lastTime ? (now - lastTime) / 1000 : 0
      lastTime = now
      const next = moveFinger(finger, stickDeflectionVelocity(nx, ny), dt, layer.getBoundingClientRect())
      if (next.x !== finger.x || next.y !== finger.y) {
        finger = next
        renderFinger()
        followFinger()
      }
      loop = requestAnimationFrame(onFrame)
    }

    function revealFinger() {
      clearTimeout(idleTimer)
      fingerEl.classList.add('is-visible', 'is-pressed')
    }

    function releaseFinger() {
      if (!fingerEl.isConnected) return
      fingerEl.classList.remove('is-pressed')
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => fingerEl.classList.remove('is-visible'), SWIPE_FINGER_IDLE_MS)
    }

    function endGesture(event) {
      if (event.pointerId !== pointerId) return
      pointerId = null
      nx = 0
      ny = 0
      cancelAnimationFrame(loop)
      loop = 0
      positionJoystickThumb(thumb)
      if (!moved) tapFinger()
      releaseFinger()
    }

    base.addEventListener('pointerdown', event => {
      if (pointerId !== null || event.button !== 0) return
      event.preventDefault()
      pointerId = event.pointerId
      base.setPointerCapture?.(event.pointerId)
      moved = false
      lastTime = 0
      ensureFinger()
      renderFinger()
      revealFinger()
      readDeflection(event)
      followFinger()
      if (!loop) loop = requestAnimationFrame(onFrame)
    })
    base.addEventListener('pointermove', event => {
      if (event.pointerId !== pointerId) return
      readDeflection(event)
    })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) base.addEventListener(type, endGesture)

    return () => {
      cancelAnimationFrame(loop)
      clearTimeout(idleTimer)
      fingerEl.remove()
    }
  }

  const stopFinger = usesStick ? mountStick() : () => {}
  if (!usesStick) {
    layer.addEventListener('pointermove', event => {
      if (event.pointerType !== 'touch') track(event)
    })
    layer.addEventListener('pointerleave', () => {
      stopScroll()
      discardPreview()
      pointer = null
    })
  }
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
    if (!active.panel.contains(event.target)) return
    const forward = usesStick || active.side === 'left' ? 'ArrowRight' : 'ArrowLeft'
    if (![forward, 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'Backspace'].includes(event.key)) return
    event.preventDefault()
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

  replace(makePanel(first, usesStick ? 'right' : 'left', false), true)
  return () => {
    stopFinger()
    stopScroll()
    discardPreview()
    layer.remove()
  }
}

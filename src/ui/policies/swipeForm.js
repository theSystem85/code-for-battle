const CONTROL_SELECTOR = 'select, input, button[data-swipe-action]'
const NEXT = { label: 'Continue', skip: true }
const FINISH = { label: 'Finish', finish: true }

function labelOf(control) {
  return control.getAttribute('aria-label')
    || control.labels?.[0]?.textContent.trim()
    || control.textContent.trim()
}

function numberField(value, min, max, step = 1) {
  return { numeric: { value: Number(value), min: Number(min), max: Number(max), step: Number(step) } }
}

function routeFields(control, base, mapWidth, mapHeight) {
  const points = control.value.split(';').map(pair => pair.split(',').map(Number))
  const writePoints = values => applyControlValue(control, values.map(pair => pair.join(',')).join(';'))
  return [
    { ...base, ...numberField(points.length, 1, 256), label: `${base.label} · Waypoints`, apply: ({ value }) => {
      const resized = points.slice(0, value)
      while (resized.length < value) resized.push([...resized.at(-1)])
      writePoints(resized)
    } },
    ...points.flatMap((pair, index) => ['X', 'Y'].map((axis, dimension) => ({
      ...base,
      ...numberField(pair[dimension], 0, Math.max(pair[dimension], ((dimension ? mapHeight : mapWidth) || 1) - 1)),
      key: `${base.key}/${index}/${axis}`,
      label: `${base.label} · Waypoint ${index + 1} ${axis}`,
      apply: ({ value }) => {
        points[index][dimension] = value
        writePoints(points)
      }
    })))
  ]
}

export function applyControlValue(control, value) {
  if (control.type === 'radio' || control.type === 'checkbox') control.checked = value
  else control.value = String(value)
  control.dispatchEvent(new Event(control.type === 'text' && !control.dataset.swipeRoute ? 'input' : 'change', { bubbles: true }))
}

export function swipeControls(form) {
  const counts = new Map()
  return [...form.querySelectorAll(CONTROL_SELECTOR)].filter(control => !control.disabled).map(control => {
    const action = control.dataset.swipeAction
    const stateId = control.closest('[data-swipe-state]')?.dataset.swipeState
    const rule = control.closest('[data-swipe-rule]')?.dataset.swipeRule
    const label = labelOf(control)
    const keyBase = JSON.stringify([stateId, rule, label, action])
    const occurrence = counts.get(keyBase) || 0
    counts.set(keyBase, occurrence + 1)
    const key = `${keyBase}/${occurrence}`
    control.dataset.swipeKey = key
    return { key, label, control, stateId, rule, action, apply: ({ value }) => applyControlValue(control, value) }
  })
}

export function swipeFields(form, {
  elseRule, explicitStart, canAddState, canAddRule, templateAvailable, mapWidth, mapHeight
}) {
  const controls = swipeControls(form)
  const addState = controls.find(field => field.action === 'add-state')
  const stateMenus = controls.filter(field => field.action === 'add-rule')
  const fields = []
  const combinedNegations = new Set()
  for (const base of controls) {
    const { key, label, control, action, rule } = base
    const isElse = action === 'add-else' || label === 'ELSE target state'
    if (isElse && elseRule !== true && (elseRule == null || rule !== elseRule)) continue
    if (control.classList.contains('policy-rule__kind') && control.value !== 'if' && explicitStart !== key && elseRule !== true) continue
    if (action === 'add-state') continue
    if (action === 'add-rule') {
      const nextState = stateMenus[stateMenus.indexOf(base) + 1]
      const choices = []
      if (canAddRule) choices.push({ label: 'Add IF rule', value: 'add-rule' })
      if (addState) choices.push({ label: 'Add state', value: 'add-state' })
      if (nextState) choices.push({ ...NEXT, label: `Continue to ${nextState.control.closest('[data-swipe-state]').dataset.swipeStateName}` })
      choices.push(FINISH)
      fields.push({ ...base, label: 'Next step', choices, keep: true,
        startAlias: !nextState ? addState?.key : undefined,
        apply: choice => {
          if (choice.value === 'add-rule') control.click()
          if (choice.value === 'add-state') addState.control.click()
        } })
      continue
    }
    if (control.classList.contains('policy-rule__kind') && control.value === 'if') {
      const negation = control.closest('[data-swipe-rule]').querySelector('.policy-cond__not input')
      combinedNegations.add(negation)
      fields.push({ ...base, label: 'IF expression', selected: Number(negation.checked),
        startAlias: negation.dataset.swipeKey,
        choices: [{ label: 'if', value: false }, { label: 'if not', value: true }],
        apply: choice => { if (choice.value !== negation.checked) applyControlValue(negation, choice.value) } })
      continue
    }
    // These still support direct editing from the form or sentence.
    if (combinedNegations.has(control)) continue
    if (explicitStart !== key && (control.type === 'radio' || action === 'group-condition' || label.endsWith(' not'))) continue
    if (action) {
      if ((action === 'add-condition' || action === 'group-condition') && !canAddRule) continue
      const addLabel = {
        'add-condition': 'Add condition',
        'group-condition': 'Group conditions',
        'add-else': 'Add ELSE'
      }[action]
      fields.push({ ...base, label: addLabel, choices: [NEXT, { label: addLabel, value: action }],
        apply: choice => { if (!choice.skip) control.click() } })
    } else if (control.tagName === 'SELECT') {
      const choices = [...control.options]
        .filter(option => !option.disabled && !(option.parentElement.tagName === 'OPTGROUP' && option.parentElement.disabled)
          && (!control.classList.contains('policy-rule__kind') || option.value === 'if')
          && (label !== 'Template' || templateAvailable(option.value)))
        .map(option => ({ label: option.textContent, value: option.value }))
      if (canAddState && (label === 'Target state' || label === 'ELSE target state')) {
        choices.push({ label: 'Create a new state', newState: true })
      }
      if (choices.length) fields.push({ ...base, choices, keep: label === 'Template', selected: choices.findIndex(choice => choice.value === control.value),
        apply: choice => { if (choice.value !== control.value) base.apply(choice) } })
    } else if (control.type === 'number') {
      fields.push({ ...base, ...numberField(control.value, control.min, control.max, control.step || 1) })
    } else if (control.dataset.swipeRoute) {
      fields.push(...routeFields(control, base, mapWidth, mapHeight))
    } else if (control.type === 'text') {
      fields.push({ ...base, choices: [{ label: control.value, value: control.value }], apply: () => {} })
    } else if (control.type === 'checkbox' || control.type === 'radio') {
      const radio = control.type === 'radio'
      fields.push({ ...base, choices: [
        { label: radio ? 'Leave start unchanged' : 'Off', value: false },
        { label: radio ? 'Start here' : 'On', value: true }
      ], selected: Number(control.checked), apply: choice => {
        if (choice.value !== control.checked && (!radio || choice.value)) base.apply(choice)
      } })
    }
  }
  return fields
}

export function swipeStep(field) {
  if (!field) return null
  const { key, label, choices, selected, numeric, keep } = field
  const state = field.control.closest('[data-swipe-state]')
  return {
    key, label: state ? `${state.dataset.swipeStateName} · ${label.replace(/^State \d+ /, '')}` : label,
    choices, selected, numeric, keep
  }
}

export function forcedSwipeChoice(step) {
  if (step?.keep) return null
  if (step?.numeric) {
    const { min, max } = step.numeric
    return min === max ? { value: min } : null
  }
  return step?.choices?.length === 1 ? step.choices[0] : null
}

export function skipForcedSwipeSteps(stage, advance) {
  let choice
  while ((choice = forcedSwipeChoice(stage.step))) stage = advance(stage, choice)
  return stage
}

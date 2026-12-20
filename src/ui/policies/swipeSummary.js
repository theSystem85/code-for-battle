import { conditionToTree } from './conditionRows.js'
import { describeLeaf } from '../../policies/policyConditions.js'
import { h } from './policyDom.js'

const label = control => control?.selectedOptions?.[0]?.textContent.replace(/^🔒 | — needs .+$/g, '') || control?.value || ''
const lower = text => text.charAt(0).toLowerCase() + text.slice(1)

export function renderSwipeSummary(container, { policy, form, edit, currentKey }) {
  const cards = new Map([...form.querySelectorAll('[data-swipe-state]')].map(card => [card.dataset.swipeState, card]))
  const rules = new Map([...form.querySelectorAll('[data-swipe-rule]')].map(row => [row.dataset.swipeRule, row]))
  const scrollTop = container.scrollTop

  function link(text, control) {
    const key = control?.dataset.swipeKey
    return key ? h('button', {
      type: 'button', class: 'swipe-summary__part', text, 'aria-current': key === currentKey ? 'true' : null,
      onClick: () => edit(key)
    }) : text
  }

  function conditionParts(condition, root) {
    const rows = root.querySelectorAll('.policy-cond__row')
    let index = 0
    function visit(node) {
      const row = rows[index++]
      if (!row) return []
      const negation = row.querySelector('.policy-cond__not input')
      const parts = node.not ? [link('not', negation), ' ('] : []
      if (node.children) {
        parts.push('(')
        node.children.forEach((child, childIndex) => {
          if (childIndex > 0) parts.push(' ', link(node.mode, rows[index]?.querySelector('.policy-cond__join')), ' ')
          parts.push(...visit(child))
        })
        parts.push(')')
      } else {
        const kind = row.querySelector('.policy-cond__kind')
        const params = [...row.querySelectorAll('.policy-cond__param select')]
        const operator = row.querySelector('.policy-cond__op')
        if (operator) {
          const count = ['unitCount', 'buildingCount'].includes(node.atom.field)
          const target = label(params[0])
          parts.push(link(count ? 'number of' : lower(label(kind)), kind))
          if (count && target) parts.push(' ', link(target.toLowerCase() === 'any' ? (node.atom.field === 'unitCount' ? 'units' : 'buildings')
            : target.toLowerCase() === 'harvester' ? 'harvesters' : lower(target), params.shift()))
          for (const param of params) parts.push(' ', link(lower(label(param)), param))
          const value = row.querySelector('.policy-cond__value')
          const mode = row.querySelector('.policy-cond__mode')
          const unit = row.querySelector('.policy-cond__unit')?.textContent
          parts.push(' ', link(label(operator), operator), ' ', link(value.value, value))
          if (unit) parts.push(' ', link(unit, mode))
          else if (mode) parts.push(' ', link(label(mode), mode))
        } else {
          parts.push(link(describeLeaf(node.atom), kind))
          for (const param of params) parts.push(' ', link(lower(label(param)), param))
        }
      }
      if (node.not) parts.push(')')
      return parts
    }
    return visit(conditionToTree(condition))
  }

  function actionParts(state) {
    const card = cards.get(state?.id)
    const action = card?.querySelector('.policy-state__effect > select')
    if (!state?.effect) return [link('wait', action)]
    const params = [...card.querySelectorAll('.policy-state__param')]
    const isUnitOrder = state.effect.type === 'buildUnits'
    const isBuildingOrder = state.effect.type === 'buildBuilding'
    const title = isUnitOrder || isBuildingOrder ? 'build' : lower(label(action))
    const parts = [link(title, action)]
    if (isUnitOrder) {
      const [unit, quantity, delivery] = params.splice(0, 3)
      if (quantity.value === '1') parts.push(' ', link('a new', quantity), ' ', link(lower(label(unit)), unit))
      else parts.push(' ', link(label(quantity), quantity), ' × ', link(label(unit), unit))
      if (delivery.value !== 'factoryRally') parts.push(', then ', link(lower(label(delivery)), delivery))
      else parts.push(' (', link('factory rally', delivery), ')')
    } else {
      if (isBuildingOrder) parts.push(' a new')
      for (const param of params) parts.push(' ', link(label(param), param))
    }
    const completion = card.querySelector('.policy-state__completion input')
    if (completion?.checked) parts.push(' and ', link('wait for completion', completion))
    return parts
  }

  function branchParts(targetId, control) {
    const target = policy.states.find(state => state.id === targetId)
    const name = target?.displayName || label(control)
    const parts = ['go to ', link(/^State \d+$/.test(name) ? lower(name) : name, control)]
    if (target?.effect) parts.push(' to ', ...actionParts(target))
    return parts
  }

  const sentences = []
  const destinations = new Set(policy.states.flatMap(state => state.transitions.flatMap(rule => [rule.to, rule.elseTo])))
  for (const state of policy.states) {
    if ((!destinations.has(state.id) || state.id === policy.initialStateId) && (state.effect || !state.transitions.length)) {
      const card = cards.get(state.id)
      const name = card?.dataset.swipeStateName
      sentences.push(h('p', null, name ? `${name} will ` : '', ...actionParts(state), '.'))
    }
    for (const rule of state.transitions) {
      const block = rules.get(rule.id)
      if (!block) continue
      const scope = policy.states.length > 1 ? `In ${cards.get(state.id)?.dataset.swipeStateName}, ` : ''
      const prefix = rule.kind === 'while' ? 'while ' : 'if '
      const conditions = block.querySelector('.policy-cond')
      const target = block.querySelector('[aria-label="Target state"]')
      const delay = rule.kind === 'after' ? [' for ', link(String(rule.delaySeconds), block.querySelector('[aria-label="Delay seconds"]')), ' seconds'] : []
      const until = rule.until ? [' until ', ...conditionParts(rule.until, block.querySelector('.policy-rule__until .policy-cond'))] : []
      sentences.push(h('p', null, scope, scope ? prefix : prefix[0].toUpperCase() + prefix.slice(1),
        ...conditionParts(rule.when, conditions), ...delay, ', then ', ...branchParts(rule.to, target), ...until, '.'))
      if (rule.elseTo) {
        sentences.push(h('p', null, 'Else, ', ...branchParts(rule.elseTo, block.querySelector('[aria-label="ELSE target state"]')), '.'))
      }
    }
  }
  container.replaceChildren(...sentences)
  container.scrollTop = scrollTop
  const current = container.querySelector('[aria-current="true"]')
  if (current) {
    const bounds = container.getBoundingClientRect()
    const button = current.getBoundingClientRect()
    if (button.top < bounds.top) container.scrollTop += button.top - bounds.top
    else if (button.bottom > bounds.bottom) container.scrollTop += button.bottom - bounds.bottom
  }
}

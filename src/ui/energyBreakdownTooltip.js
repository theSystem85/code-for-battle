import { energyBreakdown } from './energyBreakdown.js'

const ID = 'energy-breakdown-tooltip'
const bindings = new WeakMap()
let panel
let current
let previousText

function hide() {
  current?.removeAttribute('aria-describedby')
  current = null
  if (panel) panel.hidden = true
}

function position() {
  if (!current?.isConnected || !current.getClientRects().length) return hide()
  const rect = current.getBoundingClientRect()
  const margin = 8
  const width = panel.offsetWidth
  const height = panel.offsetHeight
  const left = rect.right + width + margin <= window.innerWidth ? rect.right + margin
    : rect.left >= width + margin ? rect.left - width - margin : rect.left
  const top = left === rect.left && rect.bottom + height + margin <= window.innerHeight ? rect.bottom + margin : rect.top
  panel.style.left = `${Math.max(margin, Math.min(window.innerWidth - width - margin, left))}px`
  panel.style.top = `${Math.max(margin, Math.min(window.innerHeight - height - margin, top))}px`
}

function refresh(state) {
  const data = energyBreakdown(state)
  const rows = [
    ...data.sources.map(source => [source.label, `${source.active}/${source.count} active · ${source.mw} MW`]),
    ...(!data.complete ? [['Source breakdown', 'Awaiting grid data']] : !data.sources.length ? [['Sources', 'None']] : []),
    ['Total generation', `${data.production} MW`],
    ['Consumption', `${data.consumption} MW`],
    [data.balance < 0 ? 'Deficit' : 'Surplus', `${Math.abs(data.balance)} MW`]
  ]
  const text = JSON.stringify(rows)
  if (text !== previousText) {
    previousText = text
    const heading = document.createElement('strong')
    heading.className = 'save-overview-popover__title'
    heading.textContent = 'Power generation'
    const list = document.createElement('dl')
    for (const [label, value] of rows) {
      const term = document.createElement('dt')
      term.textContent = label
      const detail = document.createElement('dd')
      detail.textContent = value
      list.append(term, detail)
    }
    panel.replaceChildren(heading, list)
  }
  position()
}

function show(trigger) {
  if (current !== trigger) hide()
  if (!panel?.isConnected) {
    panel = document.createElement('div')
    panel.id = ID
    panel.className = 'save-overview-popover energy-breakdown-tooltip'
    panel.setAttribute('role', 'tooltip')
    document.body.appendChild(panel)
    previousText = undefined
  }
  current = trigger
  panel.hidden = false
  trigger.setAttribute('aria-describedby', ID)
  refresh(bindings.get(trigger))
}

export function updateEnergyBreakdownTooltip(state) {
  for (const id of ['energyBarContainer', 'mobileEnergyBarContainer']) {
    const trigger = document.getElementById(id)
    if (!trigger) continue
    if (!bindings.has(trigger)) {
      trigger.tabIndex = 0
      trigger.setAttribute('aria-label', 'Energy balance and generation details')
      trigger.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') show(trigger) })
      trigger.addEventListener('pointerleave', () => { if (current === trigger && document.activeElement !== trigger) hide() })
      trigger.addEventListener('focus', () => show(trigger))
      trigger.addEventListener('blur', () => { if (current === trigger) hide() })
      trigger.addEventListener('keydown', event => { if (event.key === 'Escape' && current === trigger) hide() })
    }
    bindings.set(trigger, state)
  }
  // Existing energy refresh is throttled to once a second; never scan when closed.
  if (current) refresh(state)
}

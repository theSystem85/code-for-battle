import { gameState } from '../gameState.js'
import { TILE_SIZE } from '../config.js'
import { getJevSettings } from '../ai/jevSettings.js'
import { buildingData } from '../data/buildingData.js'
import { restoreScopedProductionLedger } from '../game/scopedProductionLedger.js'
import { formatJevEconomicModelIdentity } from './jevPartyControllerPicker.js'

import { ownEconomyHistory, selectedOwnPilot } from '../game/ownEconomyHistory.js'

// FEAT-dacf90eb0ea04068ba06db44f771563c — party picker and actual pilot
// endpoint are independent. Never infer attribution from queue counts.
export const JEV_ECONOMY_FEED_STATE_UNAVAILABLE = 'unavailable'

const JEV_PLAN_NOTE = 'Unavailable — no ordinary pilot request recorded.'
const JEV_HISTORY_NOTE = 'Unavailable — no pilot receipts in this session.'
const CONTROLLER_EMPTY_NOTE = 'No JEV economy controller is selected for your party. Pick a JEV model in the party controller picker in the multiplayer sidebar.'
const OWN_QUEUE_SOURCE = 'Source: your ordinary construction queue (local game data, all sources)'
const OWN_HISTORY_SOURCE = 'Source: own ordinary economy/service completion ledger'
const OWN_QUEUE_EMPTY = 'Your ordinary construction queue is empty.'
const OWN_HISTORY_EMPTY = 'No completion ledger is active for this match.'
const FOOTNOTE = 'Own data only. Last 20 pilot requests since start or load. Queue completion means production finished, before placement.'

const JEV_PANEL_ID = 'jevEconomyInfoPanel'
const ORDINARY_BUILDINGS = new Set(['powerPlant', 'oreRefinery', 'gasStation', 'hospital', 'vehicleWorkshop', 'fireDepartment'])

export function normalizeJevPartyOwner(owner) {
  return owner === 'player' ? 'player1' : owner
}

export function resolveOwnJevPartyId(state) {
  const party = normalizeJevPartyOwner(state?.humanPlayer)
  return !state?.isSpectator && !state?.replayMode && !state?.mapEditMode && /^player[1-4]$/.test(party || '') ? party : null
}

/** Own-party-only gate: the panel never renders for other parties. */
export function isOwnJevEconomyParty(state, partyId) {
  if (!partyId) return false
  return normalizeJevPartyOwner(partyId) === resolveOwnJevPartyId(state)
}

export function resolveJevEconomyOwnerLabel(state, partyId) {
  const normalized = normalizeJevPartyOwner(partyId)
  const partyState = (state?.partyStates || [])
    .find(candidate => normalizeJevPartyOwner(candidate.partyId) === normalized)
  if (partyState?.owner && partyState.owner !== 'AI') {
    return partyState.owner
  }
  if (/^player\d+$/.test(normalized || '')) {
    return `Player ${normalized.slice(-1)}`
  }
  return normalized || 'Unknown'
}

function buildingLabel(type) {
  const data = buildingData?.[type]
  if (data?.displayName) return data.displayName
  return type.replace(/[_-]/g, ' ').replace(/\b\w/g, match => match.toUpperCase())
}

function isOwnOrdinaryQueueItem(item, owner) {
  return Boolean(owner && ORDINARY_BUILDINGS.has(item?.type) &&
    (!item.owner || normalizeJevPartyOwner(item.owner) === owner))
}

function aggregateByType(items, owner) {
  const counts = new Map()
  for (const item of items || []) {
    const type = item?.type
    if (!isOwnOrdinaryQueueItem(item, owner)) continue
    counts.set(type, (counts.get(type) || 0) + 1)
  }
  return Array.from(counts.entries()).map(([type, count]) => ({
    type,
    label: buildingLabel(type),
    count
  }))
}

function readOwnLedger(state, ownPartyId) {
  const ledger = restoreScopedProductionLedger(state?.scopedProductionLedger)
  if (!ledger || ledger.owner !== ownPartyId) return null
  return { building: ledger.building, unit: ledger.unit }
}

function simTime(ms) {
  return (ms / 1000).toFixed(2) + 's'
}

export function buildOwnJevEconomyView(state, options = {}) {
  const settings = options.settings || getJevSettings()
  const production = options.production || null
  const ownPartyId = resolveOwnJevPartyId(state)
  const partyState = (state?.partyStates || [])
    .find(candidate => ownPartyId && normalizeJevPartyOwner(candidate.partyId) === ownPartyId)

  const rows = ownEconomyHistory(state)
  const latest = rows[0]
  const rawModelKey = partyState?.jevEconomicModelKey
  const modelKey = typeof rawModelKey === 'string' && rawModelKey.trim() ? rawModelKey.trim() : null

  const currentBuildingType = isOwnOrdinaryQueueItem(production?.currentBuilding, ownPartyId)
    ? production.currentBuilding.type
    : null
  const queuedBuildings = aggregateByType(production?.buildingItems, ownPartyId)
  const readyToPlace = aggregateByType(production?.completedBuildings, ownPartyId)
  const ownQueueEmpty = !currentBuildingType && queuedBuildings.length === 0 && readyToPlace.length === 0

  return {
    partyId: ownPartyId,
    ownerLabel: resolveJevEconomyOwnerLabel(state, ownPartyId),
    controller: {
      pilot: selectedOwnPilot(state, settings),
      selected: Boolean(modelKey),
      modelKey,
      identity: modelKey ? formatJevEconomicModelIdentity(modelKey, settings) : null,
      displayOnly: partyState?.jevEconomicPilotDisplayOnly === true
    },
    plan: {
      jevState: latest ? 'recorded' : JEV_ECONOMY_FEED_STATE_UNAVAILABLE,
      jevNote: latest ? `Proposed ${buildingLabel(latest.type)} at ${simTime(latest.at)} (simulation) · ${latest.model}` : JEV_PLAN_NOTE,
      own: {
        source: OWN_QUEUE_SOURCE,
        currentBuildingLabel: currentBuildingType ? buildingLabel(currentBuildingType) : null,
        queuedBuildings,
        readyToPlace,
        empty: ownQueueEmpty
      }
    },
    history: {
      jevState: latest ? 'recorded' : JEV_ECONOMY_FEED_STATE_UNAVAILABLE,
      jevNote: latest ? 'Pilot queue · simulation time' : JEV_HISTORY_NOTE,
      ...(latest && { jevEntries: rows.map(row =>
        `${simTime(row.at)} · ${buildingLabel(row.type)} · ${row.accepted ? 'Accepted' : 'Rejected (not queued)'}` +
        (row.completedAt === null ? '' : ` · Completed ${simTime(row.completedAt)}`) + ` · ${row.model}`
      ) }),
      own: readOwnLedger(state, ownPartyId)
    },
    notes: {
      controllerEmpty: CONTROLLER_EMPTY_NOTE,
      ownQueueEmpty: OWN_QUEUE_EMPTY,
      ownHistoryEmpty: OWN_HISTORY_EMPTY,
      footnote: FOOTNOTE
    }
  }
}

export function findSelectedOwnConstructionYard(state) {
  const lists = [state?.factories, state?.buildings]
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const entity of list) {
      if (!entity || entity.type !== 'constructionYard') continue
      if (entity.selected !== true || !(entity.health > 0)) continue
      if (isOwnJevEconomyParty(state, entity.owner || entity.id)) return entity
    }
  }
  return null
}

let panelOpen = false
let listenersAttached = false

// The own production queue is injected by the game orchestrator (see
// setupGameWorld in src/game/gameOrchestrator.js) instead of being imported
// here: a static import would close a selectionManager → productionQueue →
// main → inputHandler → selectionManager cycle. Without a registered source
// the own-plan rows fall back to their explicit empty state.
let productionSource = null

export function setJevEconomyProductionSource(source) {
  productionSource = typeof source === 'function' ? source : null
}

function resolveProductionSource() {
  try {
    return productionSource ? productionSource() : null
  } catch {
    return null
  }
}

function ensureJevEconomyPanel() {
  let panel = document.getElementById(JEV_PANEL_ID)
  if (panel) return panel

  panel = document.createElement('div')
  panel.id = JEV_PANEL_ID
  panel.className = 'jev-economy-tooltip money-tooltip'
  panel.setAttribute('role', 'status')
  panel.setAttribute('aria-hidden', 'true')
  panel.dataset.testid = 'jev-economy-info-panel'

  const shell = document.createElement('div')
  shell.className = 'money-tooltip__panel'

  const header = document.createElement('div')
  header.className = 'money-tooltip__header'
  const title = document.createElement('span')
  title.textContent = '🏭 JEV Ordinary Economy'
  const closeButton = document.createElement('button')
  closeButton.className = 'money-tooltip__close'
  closeButton.type = 'button'
  closeButton.setAttribute('aria-label', 'Close JEV economy info')
  closeButton.textContent = '×'
  closeButton.addEventListener('click', () => hideJevEconomyInfoPanel())
  header.appendChild(title)
  header.appendChild(closeButton)

  const content = document.createElement('div')
  content.className = 'money-tooltip__content'

  shell.appendChild(header)
  shell.appendChild(content)
  panel.appendChild(shell)
  document.body.appendChild(panel)
  return panel
}

function createSection(titleText, testid) {
  const section = document.createElement('div')
  section.className = 'money-tooltip__section'
  const header = document.createElement('div')
  header.className = 'money-tooltip__section-header'
  header.textContent = titleText
  section.appendChild(header)
  if (testid) section.dataset.testid = testid
  return section
}

function createValueRow(text, { testid, empty = false } = {}) {
  const row = document.createElement('div')
  row.className = empty
    ? 'jev-economy-tooltip__value jev-economy-tooltip__value--empty'
    : 'jev-economy-tooltip__value'
  if (testid) row.dataset.testid = testid
  row.textContent = text
  return row
}

function createSourceLabel(text, testid) {
  const row = document.createElement('div')
  row.className = 'jev-economy-tooltip__source'
  if (testid) row.dataset.testid = testid
  row.textContent = text
  return row
}

function renderJevEconomyPanel(view) {
  const panel = ensureJevEconomyPanel()
  const content = panel.querySelector('.money-tooltip__content')
  if (!content) return
  content.textContent = ''

  // Controller identity (existing picker state).
  const controllerSection = createSection('JEV controller (your party)', 'jev-economy-controller')
  if (view.controller.pilot) controllerSection.appendChild(createValueRow('Ordinary pilot setting: ' + view.controller.pilot))
  if (view.controller.selected) {
    const identityRow = createValueRow(view.controller.identity || view.controller.modelKey, {
      testid: 'jev-economy-controller-identity'
    })
    if (view.controller.displayOnly) {
      const chip = document.createElement('span')
      chip.className = 'money-tooltip__chip'
      chip.textContent = 'Display-only pilot'
      identityRow.appendChild(chip)
    }
    controllerSection.appendChild(identityRow)
  } else if (!view.controller.pilot) {
    controllerSection.appendChild(createValueRow(view.notes.controllerEmpty, {
      testid: 'jev-economy-controller-identity',
      empty: true
    }))
  }
  content.appendChild(controllerSection)

  // Economy plan: pilot receipts + own construction queue.
  const planSection = createSection('Planned buildings · ordinary pilot', 'jev-economy-plan')
  planSection.appendChild(createValueRow(view.plan.jevNote, {
    testid: 'jev-economy-jev-plan',
    empty: view.plan.jevState === JEV_ECONOMY_FEED_STATE_UNAVAILABLE
  }))
  planSection.appendChild(createSourceLabel(view.plan.own.source, 'jev-economy-own-plan-source'))
  if (view.plan.own.empty) {
    planSection.appendChild(createValueRow(view.notes.ownQueueEmpty, {
      testid: 'jev-economy-own-plan',
      empty: true
    }))
  } else {
    const rows = []
    if (view.plan.own.currentBuildingLabel) {
      rows.push(`In progress: ${view.plan.own.currentBuildingLabel}`)
    }
    for (const item of view.plan.own.queuedBuildings) {
      rows.push(`${item.label} ×${item.count}`)
    }
    for (const item of view.plan.own.readyToPlace) {
      rows.push(`Ready to place: ${item.label} ×${item.count}`)
    }
    const list = document.createElement('div')
    list.className = 'money-tooltip__list'
    list.dataset.testid = 'jev-economy-own-plan'
    rows.forEach(text => list.appendChild(createValueRow(text)))
    planSection.appendChild(list)
  }
  content.appendChild(planSection)

  // Explicit read-only sections match the existing strategic backlog's visual
  // pattern. The ordinary pilot currently provides building receipts only.
  for (const [title, testid, message] of [
    ['Planned units', 'jev-planned-units', 'Unavailable — no model-attributed unit plan is exposed.'],
    ['Map activity', 'jev-map-activity', 'Unavailable — no model-attributed map activity feed is exposed.'],
    ['JEV Direct Control', 'jev-direct-control', 'Unavailable — no verified direct-control display status is exposed.']
  ]) {
    const section = createSection(title, testid)
    section.appendChild(createValueRow(message, { empty: true }))
    content.appendChild(section)
  }

  // Purchase history: pilot receipts + own ledger counts.
  const historySection = createSection('Purchase history', 'jev-economy-history')
  historySection.appendChild(createValueRow(view.history.jevNote, {
    testid: 'jev-economy-jev-history',
    empty: view.history.jevState === JEV_ECONOMY_FEED_STATE_UNAVAILABLE
  }))
  for (const entry of view.history.jevEntries || []) historySection.appendChild(createValueRow(entry, { testid: 'jev-pilot-receipt' }))
  if (view.history.own) {
    historySection.appendChild(createSourceLabel(OWN_HISTORY_SOURCE, 'jev-economy-own-history-source'))
    historySection.appendChild(createValueRow(
      `Completed ordinary economy/service productions — ${view.history.own.building} buildings, ${view.history.own.unit} service units.`,
      { testid: 'jev-economy-own-history' }
    ))
  } else {
    historySection.appendChild(createValueRow(view.notes.ownHistoryEmpty, {
      testid: 'jev-economy-own-history',
      empty: true
    }))
  }
  content.appendChild(historySection)

  const footnote = document.createElement('div')
  footnote.className = 'jev-economy-tooltip__footnote'
  footnote.dataset.testid = 'jev-economy-footnote'
  footnote.textContent = view.notes.footnote
  content.appendChild(footnote)
}

function positionJevEconomyPanel(building) {
  const panel = ensureJevEconomyPanel()
  panel.style.transform = 'translate(-50%, 0)'
  const panelRect = panel.getBoundingClientRect()
  const gutter = 12

  const buildingCenterX = (building.x + building.width / 2) * TILE_SIZE - gameState.scrollOffset.x
  const buildingBottomY = (building.y + building.height) * TILE_SIZE - gameState.scrollOffset.y

  let left = buildingCenterX
  let top = buildingBottomY + 8

  if (left - panelRect.width / 2 < gutter) {
    left = panelRect.width / 2 + gutter
  }
  if (left + panelRect.width / 2 > window.innerWidth - gutter) {
    left = window.innerWidth - panelRect.width / 2 - gutter
  }

  if (top + panelRect.height > window.innerHeight - gutter) {
    const buildingTopY = building.y * TILE_SIZE - gameState.scrollOffset.y
    top = buildingTopY - panelRect.height - 8
  }
  if (top < gutter) {
    top = gutter
  }

  panel.style.left = `${left}px`
  panel.style.top = `${top}px`
}

function attachJevEconomyListeners() {
  if (listenersAttached) return
  listenersAttached = true

  // Keep the panel anchored only while the own construction yard stays
  // selected. Covers deselect paths that do not re-run the selection
  // handlers (for example the rally-point click on an already selected
  // yard) without adding any per-frame work.
  document.addEventListener('click', (event) => {
    if (!panelOpen) return
    const panel = document.getElementById(JEV_PANEL_ID)
    if (panel && panel.contains(event.target)) return
    if (!findSelectedOwnConstructionYard(gameState)) {
      hideJevEconomyInfoPanel()
    }
  })

  window.addEventListener('resize', () => {
    if (!panelOpen) return
    hideJevEconomyInfoPanel()
  })

  document.addEventListener('partyOwnershipChanged', hideJevEconomyInfoPanel)
  const refresh = () => {
    if (panelOpen) updateJevEconomyInfoForSelection()
  }
  document.addEventListener('ownEconomyHistoryChanged', refresh)
  document.addEventListener('jevModelPoolChanged', refresh)
}

/**
 * Event-driven entry point from the selection handlers. Renders only for the
 * player's own selected construction yard; hides otherwise.
 */
export function updateJevEconomyInfoForSelection() {
  const yard = findSelectedOwnConstructionYard(gameState)
  if (!yard || !gameState.gameStarted || gameState.gameOver) {
    hideJevEconomyInfoPanel()
    return
  }

  const view = buildOwnJevEconomyView(gameState, { production: resolveProductionSource() })
  renderJevEconomyPanel(view)
  attachJevEconomyListeners()

  const panel = ensureJevEconomyPanel()
  positionJevEconomyPanel(yard)
  panel.setAttribute('aria-hidden', 'false')
  panel.classList.add('money-tooltip--visible')
  panelOpen = true
}

export function hideJevEconomyInfoPanel() {
  const panel = document.getElementById(JEV_PANEL_ID)
  if (panel) {
    panel.querySelector('.money-tooltip__content')?.replaceChildren()
    panel.setAttribute('aria-hidden', 'true')
    panel.classList.remove('money-tooltip--visible')
  }
  panelOpen = false
}

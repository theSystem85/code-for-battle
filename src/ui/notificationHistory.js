import { getScopedProductionStatistics } from '../game/scopedProductionLedger.js'
import { projectOwnRepairs } from '../game/buildingRepairStatus.js'

// notificationHistory.js
// Persistent notification history with toggle panel in top-right corner

const MAX_HISTORY = 100
const notificationLog = []
let panelOpen = false
let panelEl = null
let badgeEl = null
let unreadCount = 0
let eventSequence = 0
let projectionGrant = null
let terminalReceipt = null
let lastTerminalScope = null
const notificationRefs = new Map()
const NEUTRAL_CODES = Object.freeze({
  'Power Plant ready to place.': 'power_plant_ready',
  'Power Plant placement blocked.': 'power_plant_placement_blocked',
  'Power Plant constructed': 'power_plant_constructed',
  'Power Plant construction canceled': 'power_plant_canceled',
  'Ore Refinery ready to place.': 'ore_refinery_ready',
  'Ore Refinery constructed': 'ore_refinery_constructed',
  'Cannot build while game is paused. Press Start to begin.': 'paused',
  'Cannot construct building: Construction Yard required.': 'construction_yard_required',
  'Building production paused: not enough money.': 'insufficient_money',
  'Repair paused: not enough money.': 'repairFunds',
  'Harvester promoted to XP level 1': 'harvester_promotion_1',
  'Harvester promoted to XP level 2': 'harvester_promotion_2',
  'Harvester promoted to XP level 3': 'harvester_promotion_3'
})
const EVENT_KINDS = new Set([...Object.values(NEUTRAL_CODES), 'unitUnderAttack', 'baseUnderAttack', 'harvesterWarning', 'harvesterPromotion', 'repairFunds', 'repairStarted', 'buildingFire', 'deliveryBlocked', 'unitLost', 'buildingLost', 'assetDamage', 'assetLost', 'terminal'])
const safeType = type => typeof type === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(type)
const sameScope = (data, state) => data?.instance === state?.gameInstanceId && data?.party === state?.humanPlayer
// Construction yards are shared by the legacy factories and buildings arrays.
// They are one structure, not two entities, regardless of the emitting path.
const assetIdentity = event => (event.assetKind === 'unit' ? 'unit' : 'structure') + ':' + (event.id || 'lost' + event.sequence)
const hasId = id => typeof id === 'string' && id.length > 0 && id.length <= 160

function ownerMetadata(event) {
  const { state, kind, source, sourceKind, sourceType, sourceId, value } = event || {}
  if (!EVENT_KINDS.has(kind) || !state?.gameInstanceId || state.replayMode || state.mapEditMode || !/^player[1-4]$/.test(state.humanPlayer)) return null
  if (source && source.owner !== state.humanPlayer) return null
  if (source && !safeType(source.type)) return null
  const type = source?.type || (safeType(sourceType) ? sourceType : null)
  const id = hasId(source?.id) ? source.id : kind === 'assetLost' && !source && hasId(sourceId) ? sourceId : null
  const assetKind = source && (state.buildings?.includes(source) || state.factories?.includes(source))
    ? 'building'
    : ['unit', 'building', 'factory'].includes(sourceKind) ? sourceKind : null
  const eventKind = kind === 'unitUnderAttack' && ['building', 'factory'].includes(assetKind) ? 'assetDamage' : kind
  const x = assetKind === 'unit' ? source?.tileX : source?.x
  const y = assetKind === 'unit' ? source?.tileY : source?.y
  const tile = Number.isSafeInteger(x) && Number.isSafeInteger(y) && x >= 0 && y >= 0 && x < state.mapTilesX && y < state.mapTilesY ? [x, y] : [null, null]
  return { sequence: ++eventSequence, instance: state.gameInstanceId, party: state.humanPlayer, kind: eventKind, type, id, assetKind, tile,
    lost: ['unitLost', 'buildingLost', 'assetLost'].includes(kind), value: kind === 'harvesterPromotion' && Number.isInteger(value) && value >= 1 && value <= 3 ? value : kind === 'terminal' && ['victory', 'defeat'].includes(value) ? value : null }
}

// Only the already-authorized own notification projection can be read by MCP;
// references are notification-only, never usable as game action entity IDs.
export function projectOwnNotifications(state, binding) {
  if (!sameScope(binding, state) || !binding?.contextGrant || state.replayMode || state.mapEditMode) return null
  if (projectionGrant !== binding.contextGrant) {
    projectionGrant = binding.contextGrant
    notificationRefs.clear()
  }
  const eligible = notificationLog.map(entry => entry.ownerEvent).filter(event => sameScope(event, state))
  const rows = eligible.slice(-32).map(event => {
    const list = event.assetKind === 'unit' ? state.units : [...(state.buildings || []), ...(state.factories || [])]
    const live = Boolean(event.id && !event.lost && list?.some(entity => entity.id === event.id && entity.owner === state.humanPlayer && entity.health > 0))
    let ref = null
    if (event.id || event.lost) {
      const key = assetIdentity(event)
      if (!notificationRefs.has(key)) notificationRefs.set(key, 'n' + globalThis.crypto.randomUUID().replaceAll('-', '').slice(0, 24))
      ref = notificationRefs.get(key)
    }
    return [event.sequence, event.kind, event.type, ref, event.tile[0], event.tile[1], event.id ? !live : event.lost, event.value]
  })
  // References are not command handles and do not outlive the bounded log.
  const currentKeys = new Set(eligible.filter(e => e.id || e.lost).map(e => assetIdentity(e)))
  for (const key of notificationRefs.keys()) if (!currentKeys.has(key)) notificationRefs.delete(key)
  return { rows, truncated: eligible.length > rows.length, newest: rows.at(-1)?.[0] ?? null }
}

export function recordOwnTerminalNotification(state, outcome) {
  if (!['victory', 'defeat'].includes(outcome) || !state?.gameInstanceId || state.replayMode || state.mapEditMode || state.isSpectator) return
  if (sameScope(lastTerminalScope, state)) return
  lastTerminalScope = { instance: state.gameInstanceId, party: state.humanPlayer }
  const binding = globalThis.window?.__CFB_SUPERVISED_READ_CONSENT__
  if (sameScope(binding, state) && binding.contextGrant) {
    const statistics = binding.role === 'host' ? getScopedProductionStatistics(state) : null
    terminalReceipt = Object.freeze({ instance: binding.instance, party: binding.party, role: binding.role, outcome,
      ...(statistics ? { statistics } : {}) })
  }
  pushNotification(outcome === 'victory' ? 'Victory' : 'Defeat', { ownerEvent: { state, kind: 'terminal', value: outcome } })
}

function installMcpNotificationProjection() {
  const page = globalThis.window
  if (!page || !Object.getOwnPropertyDescriptor(page, '__CFB_SUPERVISED_READ_CONSENT__')?.get || Object.hasOwn(page, '__CFB_OWN_NOTIFICATIONS__')) return
  Object.defineProperty(page, '__CFB_OWN_REPAIRS__', { configurable: false, value: () => projectOwnRepairs(page.gameState, page.__CFB_SUPERVISED_READ_CONSENT__) })
  Object.defineProperty(page, '__CFB_OWN_NOTIFICATIONS__', { configurable: false, value: () => projectOwnNotifications(page.gameState, page.__CFB_SUPERVISED_READ_CONSENT__) })
  Object.defineProperty(page, '__CFB_OWN_TERMINAL_RECEIPT__', { configurable: false, get: () => sameScope(terminalReceipt, page.gameState) && (page.gameState.gameOver || page.gameState.localPlayerDefeated) && terminalReceipt.outcome === page.gameState.gameResult ? terminalReceipt : null })
}

function formatTimestamp(ts) {
  const d = new Date(ts)
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  const s = String(d.getSeconds()).padStart(2, '0')
  return `${h}:${m}:${s}`
}

function ensurePanel() {
  if (panelEl) return panelEl

  // Container
  panelEl = document.createElement('div')
  panelEl.id = 'notificationHistoryPanel'
  panelEl.className = 'notif-history'
  panelEl.setAttribute('aria-hidden', 'true')

  panelEl.innerHTML = `
    <div class="notif-history__header">
      <span class="notif-history__title">Notifications</span>
      <div class="notif-history__actions">
        <button class="notif-history__clear" type="button" aria-label="Clear all" title="Clear all">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>
        </button>
        <button class="notif-history__close-btn" type="button" aria-label="Close">&times;</button>
      </div>
    </div>
    <div class="notif-history__list" role="log" aria-live="polite"></div>
    <div class="notif-history__empty">No notifications yet.</div>
  `

  document.body.appendChild(panelEl)

  panelEl.querySelector('.notif-history__close-btn').addEventListener('click', () => toggleNotificationPanel(false))
  panelEl.querySelector('.notif-history__clear').addEventListener('click', clearHistory)

  return panelEl
}

function ensureBadge() {
  if (badgeEl) return badgeEl

  badgeEl = document.createElement('button')
  badgeEl.id = 'notificationHistoryBadge'
  badgeEl.className = 'notif-badge'
  badgeEl.setAttribute('aria-label', 'Notification history')
  badgeEl.title = 'Notifications'
  badgeEl.innerHTML = `
    <svg class="notif-badge__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/>
      <path d="M13.73 21a2 2 0 01-3.46 0"/>
    </svg>
    <span class="notif-badge__count" aria-hidden="true">0</span>
  `

  document.body.appendChild(badgeEl)
  badgeEl.addEventListener('click', () => toggleNotificationPanel())

  return badgeEl
}

function renderList() {
  const panel = ensurePanel()
  const list = panel.querySelector('.notif-history__list')
  const empty = panel.querySelector('.notif-history__empty')
  if (!list) return

  if (notificationLog.length === 0) {
    list.innerHTML = ''
    empty.style.display = 'block'
    return
  }

  empty.style.display = 'none'
  // Render in reverse chronological order
  const entries = notificationLog.slice().reverse()
  list.innerHTML = entries
    .map(entry => {
      const actionable = typeof entry.onActivate === 'function'
      const tag = actionable ? 'button' : 'div'
      const llmIndicator = entry.llmPlayerId
        ? `<span class="notif-history__llm-indicator" style="background-color: ${escapeHtml(entry.llmColor || '#FF0000')}">🤖</span>`
        : ''
      return `
      <${tag}${actionable ? ' type="button"' : ''} class="notif-history__item${actionable ? ' notif-history__item--actionable' : ''}${entry.llmPlayerId ? ' notif-history__item--llm' : ''}">
        ${llmIndicator}
        <span class="notif-history__time">${formatTimestamp(entry.timestamp)}</span>
        <span class="notif-history__msg">${escapeHtml(entry.message)}</span>
      </${tag}>
    `
    })
    .join('')
  list.querySelectorAll('.notif-history__item').forEach((row, index) => {
    if (typeof entries[index].onActivate === 'function') {
      row.addEventListener('click', entries[index].onActivate)
      // Keep button activation keys from triggering game shortcuts.
      const stopActivationShortcut = event => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
      }
      row.addEventListener('keydown', stopActivationShortcut)
      row.addEventListener('keyup', stopActivationShortcut)
    }
  })
}

function escapeHtml(str) {
  const div = document.createElement('div')
  div.textContent = str
  return div.innerHTML
}

function updateBadge() {
  const badge = ensureBadge()
  const countEl = badge.querySelector('.notif-badge__count')
  if (countEl) {
    countEl.textContent = unreadCount > 99 ? '99+' : String(unreadCount)
    countEl.classList.toggle('notif-badge__count--visible', unreadCount > 0)
  }
}

export function pushNotification(message, options = {}) {
  const ownerEvent = ownerMetadata(options.ownerEvent || (!options.llmPlayerId && Object.hasOwn(NEUTRAL_CODES, message) ? { state: globalThis.window?.gameState, kind: NEUTRAL_CODES[message] } : null))
  // Collapse only terminal loss events for the same stable own entity and match.
  // Never identify entities by type or coordinates: replacements can share both.
  if (ownerEvent?.lost && ownerEvent.id && notificationLog.some(({ ownerEvent: prior }) =>
    prior?.lost && prior.id && prior.instance === ownerEvent.instance && prior.party === ownerEvent.party &&
    assetIdentity(prior) === assetIdentity(ownerEvent))) return
  notificationLog.push({
    message,
    timestamp: Date.now(),
    llmPlayerId: options.llmPlayerId || null,
    llmColor: options.llmColor || null,
    onActivate: typeof options.onActivate === 'function' ? options.onActivate : null,
    ownerEvent
  })
  if (notificationLog.length > MAX_HISTORY) {
    notificationLog.splice(0, notificationLog.length - MAX_HISTORY)
  }
  if (!globalThis.document?.body) return
  if (!panelOpen) {
    unreadCount++
    updateBadge()
  } else {
    renderList()
  }
}

export function toggleNotificationPanel(forceState) {
  const panel = ensurePanel()
  panelOpen = forceState !== undefined ? forceState : !panelOpen

  if (panelOpen) {
    unreadCount = 0
    updateBadge()
    renderList()
    panel.setAttribute('aria-hidden', 'false')
    panel.classList.add('notif-history--open')
  } else {
    panel.setAttribute('aria-hidden', 'true')
    panel.classList.remove('notif-history--open')
  }
}

function clearHistory() {
  notificationLog.length = 0
  unreadCount = 0
  updateBadge()
  renderList()
}

export function initNotificationHistory() {
  ensureBadge()
  updateBadge()
  installMcpNotificationProjection()
}

// Invoke only the existing current-owner focus link, never a new entity action.
export function focusLatestOwnNotification(state) {
  const entry = notificationLog.at(-1)
  if (!sameScope(entry?.ownerEvent, state) || typeof entry.onActivate !== 'function') return false
  entry.onActivate()
  return true
}

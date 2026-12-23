import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { changedRows, sameRow } from '../../src/ai/compactRows.js'
import { estimateTextTokens } from '../../src/ai/llmRequestBudget.js'

const VERSION = '1.2'
export const OWNER_REVISION_PATTERN = '^r[0-9a-f]{24}\\.[1-9][0-9]{0,15}$'
const revisionPattern = new RegExp(OWNER_REVISION_PATTERN)
const MAX_HISTORY = 8
const MAX_BYTES = 16_384
const columns = Object.freeze({
  economy: ['key', 'money', 'powerAvailable', 'powerProduction', 'powerConsumption', 'paused'],
  buildings: ['type', 'count'],
  production: ['type', 'status', 'reason', 'queued', 'ready', 'cost', 'lastVisibleFailure'],
  service: ['slot', 'type', 'selected', 'x', 'y', 'fuelPercent', 'mode', 'queuedOwnRecipients', 'activeOwnRecipient'],
  serviceSummary: ['key', 'count', 'truncated'],
  notifications: ['eventId', 'kind', 'assetType', 'noticeRef', 'x', 'y', 'tombstone', 'value'],
  notificationSummary: ['key', 'newest', 'truncated'],
  repairs: ['repairRef', 'type', 'x', 'y', 'health', 'maxHealth', 'status', 'cooldownSeconds'],
  repairSummary: ['key', 'truncated']
})
const allTables = Object.keys(columns)
const fail = () => Object.assign(new Error('LOCAL_UI_UNAVAILABLE'), { pilotCode: 'LOCAL_UI_UNAVAILABLE' })
const rowTable = (key, rows) => ({ columns: columns[key], rows,
  ...(key === 'production' ? { evidence: 'own_ui_only', placementConfirmation: 'use_visible_notice_not_preview_color' } : {}) })

// The projection is already bounded, owner-filtered, and sanitized within the
// consented browser. Slots are just indices in that projection, not game IDs
// or persistent entity handles. Reordering can change more rows but cannot
// silently discard information or reveal a private ID.
function compactNotifications(view) {
  const projection = view?.notifications
  if (projection && (!Array.isArray(projection.rows) || projection.rows.length > 32 || projection.rows.some(row => !Array.isArray(row) || row.length !== 8))) throw fail()
  return { notifications: projection?.rows || [], notificationSummary: [['summary', projection?.newest ?? null, projection?.truncated ?? false]] }
}

function compactProjection(view) {
  const { economy, production, service } = view || {}
  if (!economy || !production || !service || economy.error || production.error || service.error ||
    !Array.isArray(production.items) || production.items.length !== 13 || !Array.isArray(service.units) || service.units.length > 32 ||
    !economy.civilianBuildings || Object.keys(economy.civilianBuildings).length !== 8) throw fail()
  const repairs = view?.repairs
  if (repairs && (!Array.isArray(repairs.rows) || repairs.rows.length > 32 || repairs.rows.some(row => !Array.isArray(row) || row.length !== 8))) throw fail()
  return {
    repairs: repairs?.rows || [],
    repairSummary: [['summary', repairs?.truncated ?? false]],
    economy: [['summary', economy.money, economy.power.available, economy.power.production, economy.power.consumption, economy.paused]],
    buildings: Object.entries(economy.civilianBuildings),
    production: production.items.map(item => [item.type, item.status, item.reason, item.queued, item.ready, item.cost, item.lastVisibleFailure ?? null]),
    service: service.units.map((unit, index) => [index, unit.type, unit.selected, unit.tile?.x ?? null, unit.tile?.y ?? null,
      unit.fuelPercent, unit.service.mode, unit.service.queuedOwnRecipients, unit.service.activeOwnRecipient]),
    serviceSummary: [['summary', service.count, service.truncated]],
    ...compactNotifications(view)
  }
}

export function estimateOwnerContextSize(value) {
  const json = JSON.stringify(value)
  return { bytes: Buffer.byteLength(json), estimatedTokens: estimateTextTokens(json) }
}

export function createOwnerContextTracker({ maxHistory = MAX_HISTORY, notificationOnly = false } = {}) {
  const allowedTables = notificationOnly ? ['notifications', 'notificationSummary'] : allTables
  if (!Number.isSafeInteger(maxHistory) || maxHistory < 1 || maxHistory > MAX_HISTORY) throw fail()
  let grant = null
  const stream = randomBytes(12).toString('hex')
  let sequence = 0
  let revision = null
  let latest = null
  const history = new Map()
  function reset() {
    grant = null
    latest = null
    history.clear()
    // Never rewind the revision counter within this process. A prior grant
    // cannot be used as a revision of a newly consented session.
  }
  function build(view, { sinceRevision = null } = {}) {
    if (typeof view?.grant !== 'string' || !/^[a-f0-9-]{36}$/.test(view.grant) ||
      (sinceRevision !== null && (typeof sinceRevision !== 'string' || !revisionPattern.test(sinceRevision)))) { reset(); throw fail() }
    if (grant !== view.grant) { reset(); grant = view.grant }
    let next
    try { next = notificationOnly ? compactNotifications(view) : compactProjection(view) } catch { reset(); throw fail() }
    const unchanged = latest && allowedTables.every(key => sameRow(latest[key], next[key]))
    const candidateSequence = unchanged ? sequence : sequence + 1
    if (!Number.isSafeInteger(candidateSequence)) { reset(); throw fail() }
    const candidateRevision = unchanged ? revision : 'r' + stream + '.' + candidateSequence
    const base = sinceRevision === null ? null : history.get(sinceRevision)
    let response
    if (!base) {
      response = { contextVersion: VERSION, mode: sinceRevision === null ? 'initial' : 'resync', revision: candidateRevision,
        ...Object.fromEntries(allowedTables.map(key => [key, rowTable(key, next[key])])) }
    } else {
      const changes = {}
      for (const key of allowedTables) {
        const delta = changedRows(base[key], next[key])
        if (delta.created.length || delta.changed.length || delta.destroyed.length) changes[key] = delta
      }
      response = { contextVersion: VERSION, mode: 'delta', fromRevision: sinceRevision, revision: candidateRevision, changes }
    }
    // Never commit a revision if serialization exceeds a bounded budget. A
    // dropped MCP response cannot consume the client's acknowledged cursor:
    // subsequent requests explicitly provide the last *received* revision.
    if (estimateOwnerContextSize(response).bytes > MAX_BYTES) { reset(); throw fail() }
    if (!unchanged) {
      sequence = candidateSequence
      revision = candidateRevision
      latest = next
      history.set(revision, next)
      while (history.size > maxHistory) history.delete(history.keys().next().value)
    }
    return response
  }
  return { build, reset }
}

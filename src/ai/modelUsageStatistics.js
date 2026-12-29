// Numeric-only local records; no prompts, responses, model IDs or game data.
const STORAGE_KEY = 'cfb-model-token-sessions-v1'
const MAX_SESSIONS = 20
const players = ['player1', 'player2', 'player3', 'player4']
const current = new WeakMap()
const natural = value => Number.isSafeInteger(value) && value >= 0
const ownerId = owner => owner === 'player' ? 'player1' : owner
const count = value => natural(value) && value <= 1e9 ? value : null
const blank = () => ({ inputTokens: 0, outputTokens: 0, measuredRequests: 0, unknownRequests: 0 })

export function normalizeModelUsage(raw) {
  const inputTokens = count(raw?.inputTokens ?? raw?.input_tokens ?? raw?.prompt_tokens ?? raw?.prompt_eval_count)
  const outputTokens = count(raw?.outputTokens ?? raw?.output_tokens ?? raw?.completion_tokens ?? raw?.generated_tokens ?? raw?.eval_count)
  return inputTokens !== null && outputTokens !== null ? { inputTokens, outputTokens } : null
}

function sanitizeRow(row) {
  if (!row || !Object.keys(blank()).every(k => natural(row[k]))) return null
  return Object.fromEntries(Object.keys(blank()).map(k => [k, row[k]]))
}
function read() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(value)) return []
    return value.slice(0, MAX_SESSIONS).flatMap(entry => {
      if (!entry || typeof entry.id !== 'string' || !/^[a-z0-9-]{1,80}$/i.test(entry.id) || !natural(entry.startedAt)) return []
      const byPlayer = Object.fromEntries(players.flatMap(p => {
        const row = sanitizeRow(entry.byPlayer?.[p])
        return row ? [[p, row]] : []
      }))
      return [{ id: entry.id, startedAt: entry.startedAt, byPlayer }]
    })
  } catch { return [] }
}
function persist(record) {
  try {
    const rows = [record, ...read().filter(entry => entry.id !== record.id)].slice(0, MAX_SESSIONS)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows))
  } catch { /* quota or unavailable storage: live counters still work */ }
}
const isPlayable = state => state?.gameStarted === true && !state.isSpectator && !state.replayMode && !state.mapEditMode && !state.benchmarkActive
function ensure(state) {
  let session = current.get(state)
  if (session?.match !== state.gameInstanceId || !session) {
    session = { match: state.gameInstanceId, record: {
      id: globalThis.crypto?.randomUUID?.() || `session-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      startedAt: Date.now(), byPlayer: {}
    } }
    current.set(state, session)
  }
  return session
}
export function resetModelUsageStatistics(state) {
  if (state && typeof state === 'object') current.delete(state)
  if (typeof document !== 'undefined') document.dispatchEvent(new Event('modelUsageStatisticsChanged'))
}
// Supply this ONLY at an actual game request call site. A synthetic settings
// check does not supply a callback. Scope is captured before awaiting I/O.
export function captureModelUsage(state, owner) {
  const id = ownerId(owner)
  if (!isPlayable(state) || !players.includes(id)) return () => {}
  if (state.multiplayerSession?.localRole === 'guest' && id !== ownerId(state.humanPlayer)) return () => {}
  const session = ensure(state)
  let recorded = false
  return raw => {
    if (recorded) return
    recorded = true
    if (current.get(state) !== session || state.gameInstanceId !== session.match || !isPlayable(state)) return
    const row = session.record.byPlayer[id] ||= blank()
    const usage = normalizeModelUsage(raw)
    if (!usage) row.unknownRequests++
    else {
      row.inputTokens += usage.inputTokens
      row.outputTokens += usage.outputTokens
      row.measuredRequests++
    }
    persist(session.record)
    if (typeof document !== 'undefined') document.dispatchEvent(new Event('modelUsageStatisticsChanged'))
  }
}
export function currentModelUsageStatistics(state) {
  const session = current.get(state)
  return session && session.match === state.gameInstanceId ? JSON.parse(JSON.stringify(session.record)) : null
}
export function recentModelUsageStatistics() { return read() }
export function formatTokenUsageRow(owner, row) {
  return `${owner}: in ${row.inputTokens.toLocaleString('en-US')} · out ${row.outputTokens.toLocaleString('en-US')}${row.unknownRequests ? ` · ${row.unknownRequests} unreported` : ''}`
}

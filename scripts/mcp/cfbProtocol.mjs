import { OWNER_REVISION_PATTERN } from './cfbCompactOwnerContext.mjs'
import { OWN_PLANS_SCHEMA, OWN_PLACEMENT_OPTIONS_SCHEMA, matchesGameSchema, OWN_GAME_ACTION_SCHEMA, OWN_ENTITIES_SCHEMA, OWN_CATALOG_SCHEMA } from '../../src/input/mcpOwnerActionSchema.js'
// FEAT-e00288922c92435bb8b1956bad0864da — deliberately narrow local MCP pilot.
export const PROTOCOL_VERSION = '2025-11-25'
const versions = new Set([PROTOCOL_VERSION, '2025-06-18', '2025-03-26', '2024-11-05'])
const empty = { type: 'object', properties: {}, additionalProperties: false }
const panel = { type: 'object', properties: { panel: { type: 'string', enum: ['buildings', 'multiplayer', 'map_settings', 'notifications'] } }, required: ['panel'], additionalProperties: false }
const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true }
const navigate = { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true }
const tools = [
  { name: 'game_status', description: 'Read the isolated local game version, role, loading and pause status. No participant names or invite data.', inputSchema: empty, annotations: read },
  { name: 'open_panel', description: 'Open one named local UI panel without changing its settings or starting multiplayer.', inputSchema: panel, annotations: navigate },
  { name: 'own_yard_viewport', description: 'Read visible-screen intersection and size of the local own construction yard; no world positions or opponent data.', inputSchema: empty, annotations: read },
  { name: 'civilian_selection', description: 'Read aggregate selected own civilian/service unit counts only; no IDs, locations, routes or resource payloads.', inputSchema: empty, annotations: read },
  { name: 'power_plant_status', description: 'Read the local power plant button, ready count, placement mode and fixed error categories.', inputSchema: empty, annotations: read },
  { name: 'neutral_notifications', description: 'Read only explicitly allowlisted neutral construction notice categories; no raw message text.', inputSchema: empty, annotations: read }
]
const queue = {
  name: 'queue_one_power_plant',
  description: 'Click the ordinary local Power Plant production button once per disposable browser session. Only available when the owner launches with --allow-civilian-build. This never places the building.',
  inputSchema: empty,
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: false }
}
const supervisedTools = [
  { name: 'own_context', description: 'Read compact own economy, ordinary civilian building and service-unit production, service units, repair lifecycle and notification tables. Repair refs in compact read context are non-command references; obtain command refs via own_game_entities. Omit sinceRevision for a snapshot; send your last received revision for coalesced deltas; resync returns fresh columns. Service slots are projection indices, never game IDs. Production preview is not placement confirmation.', inputSchema: { type: 'object', properties: { sinceRevision: { type: 'string', pattern: OWNER_REVISION_PATTERN, maxLength: 42 } }, additionalProperties: false }, annotations: read },
  { name: 'session_status', description: 'Read own supervised local game connection, consent and explicit terminal outcome and own ordinary economy/service completion counts if a local single-player terminal receipt was captured; no invite, remote names or network details.', inputSchema: empty, annotations: read },
  { name: 'own_economy', description: 'Read own money, power and ordinary civilian building counts only.', inputSchema: empty, annotations: read },
  { name: 'own_production_status', description: 'Read ordinary own civilian building and service-unit production UI counts, canonical cost and allowlisted status; preview is not placement confirmation.', inputSchema: empty, annotations: read },
  { name: 'own_service_units', description: 'Read own civilian service units, tile, fuel and own recipient queue counts, capped at 32 entries. No entity IDs, routes or opponent information.', inputSchema: empty, annotations: read },
  { name: 'own_notifications', description: 'Read own structured notification rows. Omit sinceRevision for snapshot; use last revision for bounded deltas. Notice refs are not action handles. No arbitrary text or opponent data.', inputSchema: { type: 'object', properties: { sinceRevision: { type: 'string', pattern: OWNER_REVISION_PATTERN, maxLength: 42 } }, additionalProperties: false }, annotations: read },
  { name: 'own_yard_viewport', description: 'Read own construction-yard availability and benign map tile; no other parties.', inputSchema: empty, annotations: read }
]
const supervisedWriteTools = [
  { name: 'own_game_catalog', description: 'Read own production queue/options, static technology prerequisites or own purchasable perks; section is required.', inputSchema: OWN_CATALOG_SCHEMA, annotations: read },
  { name: 'own_game_placement_options', description: 'List only legal currently visible in-range tile coordinates for a ready ordinary own civilian building, or mode=plan for an unlocked local single-player civilian building. No placement; up to 32 rows per page, 256 total. Optional nextOffset is advisory and live state may change. Revalidate by normal place action.', inputSchema: OWN_PLACEMENT_OPTIONS_SCHEMA, annotations: read },
  { name: 'own_game_blueprints', description: 'Read own local single-player civilian reservation status only. Opaque plan refs and own service blocker refs, up to 16 rows per page. Connected multiplayer and replay unsupported.', inputSchema: OWN_PLANS_SCHEMA, annotations: read },
  { name: 'own_game_entities', description: 'Read at most 64 living own units/buildings with opaque per-grant refs, tile, HP, selection, repair status and remaining cooldown (simulation seconds); optional kind or offset.', inputSchema: OWN_ENTITIES_SCHEMA, annotations: read },
  { name: 'own_game_action', description: 'Explicitly consented game-only commands on own entities: produce, place, plan_building / retry_plan / cancel_plan (confirm true; local single-player civilian only), select, move, path, stop, repair, sell (confirm true), map jump/scroll, serviceGroup / serviceGroupArea (heal/refuel/repair) or purchasePerk. Produce count 1–8 is supported for ordinary service units only; batches may be partially accepted and are not atomic. Unique requestId required; submitted is not authoritative completion.', inputSchema: OWN_GAME_ACTION_SCHEMA, annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false, idempotentHint: false } }
]
const serverInfo = { name: 'cfb-local-ui-pilot', version: '0.1.0' }
const error = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
const result = (id, value) => ({ jsonrpc: '2.0', id, result: value })
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function validArgs(schema, value) {
  if (!plain(value)) return false
  const keys = Object.keys(value)
  if (keys.some(key => !Object.hasOwn(schema.properties, key))) return false
  if (schema.required?.some(key => !Object.hasOwn(value, key))) return false
  return keys.every(key => {
    const field = schema.properties[key]
    return typeof value[key] === 'string' && (field.enum?.includes(value[key]) ||
      (field.pattern && value[key].length <= field.maxLength && new RegExp(field.pattern).test(value[key])))
  })
}

export function createCfbMcpProtocol({ adapter, allowCivilianBuild = false, supervised = false, allowWrite = false }) {
  // The host owner opts in at process launch. Callers cannot enable new capabilities.
  const offered = supervised ? (allowWrite ? [...supervisedTools, ...supervisedWriteTools] : supervisedTools) : allowCivilianBuild ? [...tools, queue] : tools
  const byName = new Map(offered.map(tool => [tool.name, tool]))
  let initialized = false
  let ready = false
  return async request => {
    if (!plain(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string') return error(null, -32600, 'Invalid request')
    const { id, method, params = {} } = request
    if (id === undefined) {
      if (method === 'notifications/initialized' && initialized) ready = true
      return null
    }
    if (!['string', 'number'].includes(typeof id) || !plain(params)) return error(null, -32600, 'Invalid request')
    if (method === 'initialize') {
      if (initialized) return error(id, -32600, 'Already initialized')
      if (typeof params.protocolVersion !== 'string') return error(id, -32602, 'Invalid protocol version')
      initialized = true
      return result(id, {
        protocolVersion: versions.has(params.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo,
        instructions: supervised && allowWrite ? 'Owner manually joins and separately grants read and write consent. Only own in-game entities, fixed UI actions; submitted is not completion. No arbitrary scripts or opponent data.' : supervised ? 'Owner manually joins and grants read consent in a new loopback browser. Own read-only economy and civilian service UI only; no actions, credentials or other-player data.' : 'One disposable loopback browser; no existing game, public listener, credentials, opponent data, arbitrary evaluation or attack controls.'
      })
    }
    if (method === 'ping') return result(id, {})
    // Modern clients may probe server/discover and use the standard legacy fallback.
    if (method === 'server/discover') return error(id, -32601, 'Method not found')
    if (!ready) return error(id, -32000, 'Initialize the local pilot first')
    if (method === 'tools/list') return result(id, { tools: offered })
    if (method !== 'tools/call') return error(id, -32601, 'Method not found')
    const tool = byName.get(params.name)
    if (!tool || !(supervisedWriteTools.includes(tool) ? matchesGameSchema(tool.inputSchema, params.arguments ?? {}) : validArgs(tool.inputSchema, params.arguments ?? {}))) return error(id, -32602, 'Tool or arguments not allowed')
    try {
      const value = await adapter.call(tool.name, params.arguments ?? {})
      return result(id, { content: [{ type: 'text', text: JSON.stringify(value) }] })
    } catch (failure) {
      // Only adapter-defined stable codes may leave this process; never raw errors,
      // filenames, URLs, browser logs, credentials or application messages.
      const code = typeof failure?.pilotCode === 'string' ? failure.pilotCode : 'LOCAL_UI_UNAVAILABLE'
      const safe = ['LOCAL_UI_UNAVAILABLE', 'UNSUPPORTED_SESSION', 'NOT_READY', 'BUILD_NOT_AVAILABLE', 'QUEUE_ALREADY_USED', 'CONSENT_REQUIRED', 'SESSION_NOT_CURRENT', 'WRITE_CONSENT_REQUIRED', 'INVALID_ACTION', 'DUPLICATE_REQUEST', 'GRANT_LIMIT', 'RATE_LIMIT', 'GAME_PAUSED', 'INVALID_POSITION', 'OUTSIDE_BUILD_RANGE', 'PLACEMENT_BLOCKED', 'PLACE_READY_FIRST', 'QUEUE_LIMIT', 'NOT_ACCEPTED', 'REPAIR_FULL_HEALTH', 'REPAIR_UNAVAILABLE', 'GROUP_LIMIT', 'DEPENDENT_PLANS', 'UNKNOWN_ENTITY'].includes(code) ? code : 'LOCAL_UI_UNAVAILABLE'
      return result(id, { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: safe }) }] })
    }
  }
}

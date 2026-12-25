// Shared fixed schemas for the local supervised game adapter and its browser end.
// This is an in-game UI interface, never a generic command or script executor.
import { MCP_PLACEMENT_TYPES, MCP_PLACEMENT_LIMIT, MCP_PLACEMENT_MAX_OPTIONS } from './mcpPlacementOptions.js'
import { MAX_MCP_PRODUCTION_BATCH } from './mcpProductionBatch.js'
const string = (pattern, maxLength) => ({ type: 'string', pattern, maxLength })
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum })
const array = (items, maxItems, minItems = 1) => ({ type: 'array', items, minItems, maxItems })
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false })
const choice = (...values) => ({ type: 'string', enum: values })
const planRef = string('^p[0-9a-f]{24}$', 25)
const ref = string('^e[0-9a-f]{24}$', 25)
const refs = array(ref, 32)
const coord = integer(0, 4095)
const point = object({ x: coord, y: coord }, ['x', 'y'])
const type = string('^[a-zA-Z0-9_-]{1,48}$', 48)
const actionFields = Object.freeze({
  produce: object({ kind: choice('unit', 'building'), itemType: type, count: integer(1, MAX_MCP_PRODUCTION_BATCH) }, ['kind', 'itemType']),
  place: object({ itemType: type, x: coord, y: coord }, ['itemType', 'x', 'y']),
  plan_building: object({ itemType: choice(...MCP_PLACEMENT_TYPES), x: coord, y: coord }, ['itemType', 'x', 'y']),
  retry_plan: object({ ref: planRef }, ['ref']),
  cancel_plan: object({ ref: planRef, confirm: { type: 'boolean', const: true } }, ['ref', 'confirm']),
  select: object({ refs: array(ref, 32, 0) }, ['refs']),
  move: object({ refs, x: coord, y: coord }, ['refs', 'x', 'y']),
  path: object({ refs, points: array(point, 16) }, ['refs', 'points']),
  stop: object({ refs }, ['refs']),
  repair: object({ ref }, ['ref']),
  sell: object({ ref, confirm: { type: 'boolean', const: true } }, ['ref', 'confirm']),
  jump: point,
  scroll: object({ dx: integer(-64, 64), dy: integer(-64, 64) }, ['dx', 'dy']),
  serviceGroup: object({ refs, targets: refs, mode: choice('heal', 'refuel', 'repair') }, ['refs', 'targets', 'mode']),
  serviceGroupArea: object({ refs, from: point, to: point, mode: choice('heal', 'refuel', 'repair') }, ['refs', 'from', 'to', 'mode']),
  purchasePerk: object({ perkId: string('^[a-zA-Z0-9.]{1,72}$', 72) }, ['perkId'])
})
const requestId = string('^[A-Za-z0-9_-]{8,64}$', 64)
export const OWN_GAME_ACTION_SCHEMA = { type: 'object', oneOf: Object.entries(actionFields).map(([action, schema]) => object({
  action: choice(action), requestId, ...schema.properties
}, ['action', 'requestId', ...schema.required])) }
export const OWN_PLACEMENT_OPTIONS_SCHEMA = object({ itemType: choice(...MCP_PLACEMENT_TYPES), mode: choice('ready', 'plan'), offset: integer(0, MCP_PLACEMENT_MAX_OPTIONS - 1), limit: integer(1, MCP_PLACEMENT_LIMIT) }, ['itemType'])
export const OWN_PLANS_SCHEMA = object({ offset: integer(0, 31) })
export const OWN_ENTITIES_SCHEMA = object({ offset: integer(0, 4096), kind: choice('unit', 'building') })
export const OWN_CATALOG_SCHEMA = object({ section: choice('production', 'tech', 'perks') }, ['section'])
export function matchesGameSchema(schema, value) {
  if (schema.oneOf) return schema.oneOf.filter(item => matchesGameSchema(item, value)).length === 1
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    if (schema.required?.some(key => !Object.hasOwn(value, key))) return false
    return Object.keys(value).every(key => Object.hasOwn(schema.properties, key) && matchesGameSchema(schema.properties[key], value[key]))
  }
  if (schema.type === 'array') return Array.isArray(value) && value.length >= schema.minItems && value.length <= schema.maxItems && value.every(item => matchesGameSchema(schema.items, item))
  if (schema.type === 'string') return typeof value === 'string' && (schema.enum ? schema.enum.includes(value) : value.length <= schema.maxLength && new RegExp(schema.pattern).test(value))
  if (schema.type === 'integer') return Number.isSafeInteger(value) && value >= schema.minimum && value <= schema.maximum
  if (schema.type === 'boolean') return typeof value === 'boolean' && value === schema.const
  return false
}

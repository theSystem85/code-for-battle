// FEAT-b673fb5d0044424a8b42902bd9cdb979 — placeholder names, cheat aliases and option lists.
// The cheat parser and the placeholder picker both read this module.
import { UNIT_PROPERTIES } from '../config.js'
import { buildingData } from '../data/buildingData.js'

export const PARTY_ALIAS_MAP = {
  green: 'player1',
  red: 'player2',
  blue: 'player3',
  yellow: 'player4',
  player: 'player1',
  enemy: 'player2',
  player1: 'player1',
  player2: 'player2',
  player3: 'player3',
  player4: 'player4'
}

export const PLACEHOLDER_SEARCH_MIN = 8

const PLACEHOLDER_PATTERN = /\[[^[\]]+\]/
const NUMBER_NAME = /amount|value|percent|number|stars|xp|hp|fuel|medics/

export const CHEAT_TEMPLATES = [
  { template: 'godmode [on|off]', description: 'Toggle invincibility for all units' },
  { template: 'give [amount]', description: 'Add money to your party' },
  { template: 'give [party] [amount]', description: 'Add money to a party, for example give red 5000' },
  { template: 'money [amount]', description: 'Set your money to a specific amount' },
  { template: 'hp [amount]', description: 'Set HP of the selected unit(s)' },
  { template: 'hp [amount]%', description: 'Set HP of the selected unit(s) to a percent of maximum' },
  { template: 'status', description: 'Show the current cheat status' },
  { template: 'fuel [amount|percent%]', description: 'Set the fuel level of the selected unit' },
  { template: 'medics [amount]', description: 'Set the medic count of the selected ambulance(s)' },
  { template: 'ammo [value|percent%|+/-value|+/-percent%]', description: 'Set or adjust ammo for selected units and buildings with ammo bars' },
  { template: 'ammo load [amount|percent%]', description: 'Set ammo cargo on selected trucks, helipads and airstrips' },
  { template: 'xp [amount]', description: 'Set XP for the selected combat units' },
  { template: 'xp +[amount]', description: 'Add XP to the selected combat units' },
  { template: 'xp -[amount]', description: 'Remove XP from the selected combat units' },
  { template: 'stars [amount]', description: 'Add or remove stars on selected units or your account, for example stars 3 or stars -3' },
  { template: 'perks unlock', description: 'Unlock all perks for your party' },
  { template: 'partyme [party]', description: 'Switch your player party and reassign your forces' },
  { template: 'party [color|player]', description: 'Change the party of the selected unit(s)' },
  { template: 'kill', description: 'Destroy all selected units or buildings' },
  { template: 'recover [party]', description: 'Recover the selected wreck for a party (defaults to you)' },
  { template: 'enemycontrol [on|off]', description: 'Toggle control of enemy units' },
  { template: 'driver', description: 'Toggle the driver of the selected unit' },
  { template: 'commander', description: 'Toggle the commander of the selected unit' },
  { template: 'loader', description: 'Toggle the loader of the selected unit' },
  { template: 'gunner', description: 'Toggle the gunner of the selected unit' },
  { template: '[type] [amount] [party]', description: 'Spawn units around the cursor. Defaults to your party and a count of one' },
  { template: 'build [type] [party]', description: 'Spawn a building near the cursor. Defaults to your party' },
  { template: 'mine [party]', description: 'Deploy a mine at the cursor (defaults to you)' },
  { template: 'mines [WxH][gG] [party]', description: 'Drop a minefield pattern, for example mines 2x3g1' },
  { template: '[WxH][gG]', description: 'Shorthand minefield, for example 3x1 or 3x1g0' }
]

function aliasForKey(key) {
  return key === 'c5Galaxy' ? 'c5' : key.toLowerCase()
}

function aliasMap(keys) {
  const map = Object.create(null)
  for (const key of keys) map[aliasForKey(key)] = key
  return map
}

let unitTypeMap = null
let buildingTypeMap = null

export function getUnitTypeMap() {
  if (!unitTypeMap) unitTypeMap = aliasMap(Object.keys(UNIT_PROPERTIES))
  return unitTypeMap
}

export function getBuildingTypeMap() {
  if (!buildingTypeMap) buildingTypeMap = aliasMap(Object.keys(buildingData))
  return buildingTypeMap
}

export function resolvePartyAlias(alias) {
  if (!alias) return null
  return PARTY_ALIAS_MAP[String(alias).toLowerCase()] || null
}

export function resolveUnitTypeAlias(alias) {
  if (!alias) return null
  return getUnitTypeMap()[String(alias).toLowerCase()] || null
}

export function resolveBuildingTypeAlias(alias) {
  if (!alias) return null
  return getBuildingTypeMap()[String(alias).toLowerCase()] || null
}

function optionsFromMap(map) {
  return Object.keys(map).sort((a, b) => a.localeCompare(b)).map(value => ({ value, label: value }))
}

export function getUnitTypeOptions() {
  return optionsFromMap(getUnitTypeMap())
}

export function getBuildingTypeOptions() {
  return optionsFromMap(getBuildingTypeMap())
}

export function getPartyOptions() {
  return Object.keys(PARTY_ALIAS_MAP).map(value => ({ value, label: value }))
}

export function findPlaceholders(text) {
  const source = String(text ?? '')
  const found = []
  const pattern = new RegExp(PLACEHOLDER_PATTERN.source, 'g')
  let match = pattern.exec(source)
  while (match) {
    found.push({
      start: match.index,
      end: match.index + match[0].length,
      raw: match[0],
      name: match[0].slice(1, -1).trim()
    })
    match = pattern.exec(source)
  }
  return found
}

export function replacePlaceholder(text, occurrenceIndex, value) {
  const source = String(text ?? '')
  const placeholders = findPlaceholders(source)
  const target = placeholders[occurrenceIndex]
  const replacement = String(value ?? '').trim()
  if (!target || !replacement) return source
  return source.slice(0, target.start) + replacement + source.slice(target.end)
}

export function nextPlaceholderIndex(count, currentIndex) {
  if (count <= 0) return -1
  if (currentIndex < 0) return 0
  if (count === 1) return -1
  return (currentIndex + 1) % count
}

export function placeholderIndexAtCaret(text, caret) {
  const position = Number.isFinite(caret) ? caret : 0
  return findPlaceholders(text).findIndex(item => position >= item.start && position <= item.end)
}

export function commandContext(text, placeholder) {
  const source = String(text ?? '')
  const start = placeholder?.start ?? 0
  const end = placeholder?.end ?? start
  const before = source.slice(0, start)
  const head = source.trimStart().split(/\s+/)[0]?.toLowerCase() ?? ''
  const command = head.startsWith('[') ? 'spawn' : head
  const ammoLoad = /^\s*ammo\s+load\b/i.test(source)
  return {
    command: ammoLoad ? 'ammo load' : command,
    signPrefix: /[+-]$/.test(before),
    percentSuffix: source[end] === '%',
    name: String(placeholder?.name ?? '')
  }
}

export function resolvePlaceholderKind(name, context = {}) {
  const normalized = String(name ?? '').trim().toLowerCase()
  if (!normalized) return null
  if (normalized === 'type') return context.command === 'build' ? 'buildingType' : 'unitType'
  if (normalized === 'party' || normalized === 'color|player' || normalized === 'color' || normalized === 'player') {
    return 'party'
  }
  if (normalized === 'on|off' || normalized === 'state' || normalized === 'bool' || normalized === 'boolean') {
    return 'boolean'
  }
  if (normalized === 'wxh') return 'mineSize'
  if (normalized === 'gg') return 'mineGap'
  if (normalized === 'pattern') return 'minePattern'
  if (NUMBER_NAME.test(normalized)) return 'number'
  return null
}

function preset(values) {
  return values.map(value => ({ value, label: value }))
}

export function numberPresetValues(context = {}) {
  const name = String(context.name ?? '').toLowerCase()
  const includesPercent = name.includes('percent') || name.includes('%')
  const includesSigned = name.includes('+/-') || name.includes('+-')
  if (context.percentSuffix || context.signPrefix) return ['1', '10', '25', '50', '100', '500', '1000']
  const command = context.command
  if (command === 'give' || command === 'money') return ['1000', '5000', '10000', '50000', '100000']
  if (command === 'medics') return ['0', '1', '2', '3', '4']
  if (command === 'ammo load') return ['0', '10', '50%', '100%', '+10', '-10']
  if (command === 'ammo') return ['0', '1', '10', '50%', '100%', '+10', '-10', '+25%', '-25%']
  if (command === 'xp') return ['0', '100', '500', '1000', '+100', '+500', '-100']
  if (command === 'stars') return ['1', '3', '5', '-1', '-3']
  if (command === 'spawn') return ['1', '2', '5', '10', '20']
  if (command === 'fuel' || command === 'hp') return ['1', '50', '100', '50%', '100%']
  if (includesSigned || includesPercent) return ['1', '10', '50%', '100%', '+10', '-10']
  return ['1', '10', '100', '1000']
}

const BOOLEAN_OPTIONS = [{ value: 'on', label: 'on' }, { value: 'off', label: 'off' }]
const MINE_SIZE_OPTIONS = preset(['1x1', '2x2', '2x3', '3x1', '3x3', '4x4', '5x5'])
const MINE_GAP_OPTIONS = preset(['g0', 'g1', 'g2', 'g3'])
const MINE_PATTERN_OPTIONS = preset(['2x3g1', '3x1', '3x1g0', '4x4g1', '1x5'])

export function getPlaceholderOptions(name, context = {}) {
  const kind = resolvePlaceholderKind(name, context)
  if (kind === 'unitType') return { kind, allowFreeEntry: false, options: getUnitTypeOptions() }
  if (kind === 'buildingType') return { kind, allowFreeEntry: false, options: getBuildingTypeOptions() }
  if (kind === 'party') return { kind, allowFreeEntry: false, options: getPartyOptions() }
  if (kind === 'boolean') return { kind, allowFreeEntry: false, options: BOOLEAN_OPTIONS }
  if (kind === 'mineSize') return { kind, allowFreeEntry: true, options: MINE_SIZE_OPTIONS }
  if (kind === 'mineGap') return { kind, allowFreeEntry: true, options: MINE_GAP_OPTIONS }
  if (kind === 'minePattern') return { kind, allowFreeEntry: true, options: MINE_PATTERN_OPTIONS }
  if (kind === 'number') return { kind, allowFreeEntry: true, options: preset(numberPresetValues(context)) }
  return { kind: null, allowFreeEntry: true, options: [] }
}

export function filterPlaceholderOptions(options, query) {
  const needle = String(query ?? '').trim().toLowerCase()
  if (!needle) return options
  return options.filter(option =>
    option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle)
  )
}

export function placeholderListNeedsSearch(options) {
  return options.length >= PLACEHOLDER_SEARCH_MIN
}

export function isAcceptableFreeEntry(kind, value) {
  const trimmed = String(value ?? '').trim()
  if (!trimmed || /\s/.test(trimmed)) return false
  if (kind === null) return true
  if (kind === 'number') return /^[+-]?\d[\d,]*(?:\.\d+)?%?$/.test(trimmed)
  if (kind === 'mineSize') return /^\d+x\d+$/i.test(trimmed)
  if (kind === 'mineGap') return /^g\d+$/i.test(trimmed)
  if (kind === 'minePattern') return /^\d+x\d+(?:g\d+)?$/i.test(trimmed)
  return true
}

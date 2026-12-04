import { describe, expect, it } from 'vitest'
import { UNIT_PROPERTIES } from '../../src/config.js'
import { buildingData } from '../../src/data/buildingData.js'
import {
  CHEAT_TEMPLATES,
  commandContext,
  filterPlaceholderOptions,
  findPlaceholders,
  getBuildingTypeOptions,
  getPartyOptions,
  getPlaceholderOptions,
  getUnitTypeOptions,
  isAcceptableFreeEntry,
  nextPlaceholderIndex,
  placeholderIndexAtCaret,
  replacePlaceholder,
  resolveBuildingTypeAlias,
  resolvePartyAlias,
  resolvePlaceholderKind,
  resolveUnitTypeAlias
} from '../../src/input/cheatPlaceholders.js'

function aliases(keys) {
  return keys.map(key => key === 'c5Galaxy' ? 'c5' : key.toLowerCase()).sort((a, b) => a.localeCompare(b))
}

describe('cheat placeholder catalogue', () => {
  it('[U07454] finds every bracket token and replaces only the chosen one', () => {
    const template = 'mines [WxH][gG] [party]'
    const placeholders = findPlaceholders(template)
    expect(placeholders.map(item => item.name)).toEqual(['WxH', 'gG', 'party'])
    expect(placeholders[0]).toMatchObject({ start: 6, end: 11, raw: '[WxH]' })
    expect(replacePlaceholder(template, 0, '2x3')).toBe('mines 2x3[gG] [party]')
    expect(replacePlaceholder('build [type] [party]', 1, 'red')).toBe('build [type] red')
    expect(replacePlaceholder('give [amount]', 0, ' 10000 ')).toBe('give 10000')
    expect(replacePlaceholder('give [amount]', 4, '10')).toBe('give [amount]')
    expect(replacePlaceholder('status', 0, 'on')).toBe('status')
  })

  it('[U07455] lists the unit, building and party values the cheat parser accepts', () => {
    expect(getUnitTypeOptions().map(option => option.value)).toEqual(aliases(Object.keys(UNIT_PROPERTIES)))
    expect(getBuildingTypeOptions().map(option => option.value)).toEqual(aliases(Object.keys(buildingData)))
    expect(getUnitTypeOptions().some(option => option.value === 'apache')).toBe(true)
    expect(resolveUnitTypeAlias('Apache')).toBe('apache')
    expect(resolveUnitTypeAlias('c5')).toBe('c5Galaxy')
    expect(resolveUnitTypeAlias('nope')).toBeNull()
    expect(resolveBuildingTypeAlias('Helipad')).toBe('helipad')
    expect(getPartyOptions().map(option => option.value)).toEqual([
      'green', 'red', 'blue', 'yellow', 'player', 'enemy', 'player1', 'player2', 'player3', 'player4'
    ])
    expect(resolvePartyAlias('red')).toBe('player2')
    expect(resolvePartyAlias('YELLOW')).toBe('player4')
    expect(resolvePartyAlias('purple')).toBeNull()
  })

  it('[U07456] maps each template placeholder to options from that catalogue', () => {
    const unresolved = []
    for (const entry of CHEAT_TEMPLATES) {
      const placeholders = findPlaceholders(entry.template)
      placeholders.forEach(placeholder => {
        const context = commandContext(entry.template, placeholder)
        const spec = getPlaceholderOptions(placeholder.name, context)
        if (!spec.kind || spec.options.length === 0) unresolved.push(`${entry.template} ${placeholder.raw}`)
      })
    }
    expect(unresolved).toEqual([])

    const spawn = '[type] [amount] [party]'
    const [unitType, amount, party] = findPlaceholders(spawn)
    expect(resolvePlaceholderKind(unitType.name, commandContext(spawn, unitType))).toBe('unitType')
    expect(getPlaceholderOptions(amount.name, commandContext(spawn, amount)).options.map(option => option.value))
      .toEqual(['1', '2', '5', '10', '20'])
    expect(getPlaceholderOptions(party.name, commandContext(spawn, party)).options.some(option => option.value === 'red')).toBe(true)

    const build = 'build [type] [party]'
    const building = findPlaceholders(build)[0]
    expect(resolvePlaceholderKind(building.name, commandContext(build, building))).toBe('buildingType')
    expect(getPlaceholderOptions(building.name, commandContext(build, building)).options.some(option => option.value === 'helipad')).toBe(true)

    const give = findPlaceholders('give [amount]')[0]
    expect(getPlaceholderOptions(give.name, commandContext('give [amount]', give)).options.map(option => option.value))
      .toContain('10000')

    const signedXp = findPlaceholders('xp +[amount]')[0]
    expect(getPlaceholderOptions(signedXp.name, commandContext('xp +[amount]', signedXp)).options.map(option => option.value))
      .not.toContain('+100')

    const toggle = findPlaceholders('godmode [on|off]')[0]
    expect(getPlaceholderOptions(toggle.name, commandContext('godmode [on|off]', toggle)).options.map(option => option.value))
      .toEqual(['on', 'off'])

    const ammo = findPlaceholders('ammo [value|percent%|+/-value|+/-percent%]')[0]
    expect(getPlaceholderOptions(ammo.name, commandContext('ammo [value|percent%|+/-value|+/-percent%]', ammo)).options
      .map(option => option.value)).toEqual(['0', '1', '10', '50%', '100%', '+10', '-10', '+25%', '-25%'])

    expect(filterPlaceholderOptions(getUnitTypeOptions(), 'apa').map(option => option.value)).toContain('apache')
    expect(filterPlaceholderOptions(getUnitTypeOptions(), 'apa').some(option => option.value.includes('tank'))).toBe(false)
    expect(nextPlaceholderIndex(3, 1)).toBe(2)
    expect(nextPlaceholderIndex(3, 2)).toBe(0)
    expect(nextPlaceholderIndex(1, 0)).toBe(-1)
    expect(placeholderIndexAtCaret('build [type] [party]', 8)).toBe(0)
    expect(isAcceptableFreeEntry('number', '+25%')).toBe(true)
    expect(isAcceptableFreeEntry('number', 'lots')).toBe(false)
    expect(isAcceptableFreeEntry('mineSize', '2x3')).toBe(true)
    expect(isAcceptableFreeEntry('mineGap', 'g1')).toBe(true)
    expect(isAcceptableFreeEntry(null, 'custom')).toBe(true)
  })
})

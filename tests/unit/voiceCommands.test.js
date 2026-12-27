import { describe, expect, it } from 'vitest'
import { compileMappings, defaults } from '../../src/voice/commandRegistry.js'

describe('voice input grammar', () => {
  it('[U99090] matches default quantity and singular aliases', () => {
    const grammar = compileMappings(defaults())
    expect(grammar.errors).toEqual([])
    expect(grammar.match('Build two power plants.')).toMatchObject({ command: { id: 'build-powerPlant' }, quantity: 2 })
    expect(grammar.match('build power plant')).toMatchObject({ command: { id: 'build-powerPlant' }, quantity: 1 })
    expect(grammar.match('clear harvester')).toMatchObject({ command: { id: 'clear-harvester' } })
    expect(grammar.match('build no more harvesters')).toMatchObject({ command: { id: 'clear-harvester' } })
    expect(grammar.match('build 21 harvesters')).toBeNull()
  })
  it('[U99091] rejects ambiguous remapped phrases and allows defaults restored', () => {
    const mappings = { ...defaults(), pause: 'focus' }
    expect(compileMappings(mappings).errors).toContain('Duplicate: focus')
    expect(compileMappings({ ...defaults(), pause: 'take a break' }).match('take a break').command.id).toBe('pause')
    expect(compileMappings(defaults()).errors).toEqual([])
  })
  it('[U99092] declines unknown or unsupported instructions', () => {
    const grammar = compileMappings(defaults())
    expect(grammar.match('do anything')).toBeNull()
    expect(grammar.match('group 1')).toBeNull()
    expect(compileMappings({ ...defaults(), pause: 'pause {number}' }).errors.length).toBeGreaterThan(0)
  })
})

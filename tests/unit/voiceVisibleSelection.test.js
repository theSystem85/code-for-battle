import { describe, expect, it, vi } from 'vitest'
import { compileMappings, defaults } from '../../src/voice/commandRegistry.js'
import { visibleOwnUnitsOfType } from '../../src/voice/visibleSelection.js'

const state = { humanPlayer: 'player1', scrollOffset: { x: 100, y: 200 } }
const bounds = { left: 0, top: 0, width: 100, height: 100 }
const unit = (id, x, y, extra = {}) => ({ id, owner: 'player1', type: 'harvester', health: 100, x, y, ...extra })
const center = u => ({ centerX: u.x, centerY: u.y })
describe('voice viewport selection', () => {
  it('[U99110] matches one/all own nominal selection phrases and editable defaults', () => {
    const grammar = compileMappings(defaults())
    expect(grammar.errors).toEqual([])
    expect(grammar.match('select one harvester').command).toMatchObject({ selectionType: 'harvester', allVisible: false })
    expect(grammar.match('select all harvesters').command).toMatchObject({ selectionType: 'harvester', allVisible: true })
    expect(compileMappings({ ...defaults(), 'select-all-harvester': 'choose my miners' }).match('choose my miners').command.allVisible).toBe(true)
  })
  it('[U99111] rejects offscreen, edge, blocked, dead, nonmatching and foreign units', () => {
    const good = unit('good', 120, 230), foreign = unit('foreign', 120, 230, { owner: 'player2' })
    const getCenter = vi.fn(center)
    const result = visibleOwnUnitsOfType('harvester', [
      good, foreign, unit('left', 99, 220), unit('right', 200, 220), unit('bottom', 120, 300),
      unit('hidden', 130, 240), unit('dead', 120, 230, { health: 0 }), unit('other', 120, 230, { type: 'ambulance' })
    ], state, bounds, { center: getCenter, selectable: () => true, exposed: x => x !== 30 })
    expect(result).toEqual([good])
    expect(getCenter).not.toHaveBeenCalledWith(foreign)
  })
  it('[U99112] fog requires both visible and discovered and viewport must be usable', () => {
    const a = unit('a', 120, 230), b = unit('b', 150, 230)
    const fog = Array.from({ length: 10 }, () => Array(10).fill(null))
    fog[7][3] = { discovered: true, visible: true }
    fog[7][4] = { discovered: true, visible: false }
    expect(visibleOwnUnitsOfType('harvester', [a,b], { ...state, shadowOfWarEnabled: true, visibilityMap: fog }, bounds, { center, selectable: () => true })).toEqual([a])
    expect(visibleOwnUnitsOfType('harvester', [a], state, { ...bounds, width: 0 }, { center })).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { encodeCompactSave } from '../../src/saveFormat.js'
import { formatSaveBytes, formatSaveElapsed, summarizeSave } from '../../src/ui/saveOverview.js'

const fixture = {
  label: 'Résumé',
  time: 123,
  state: {
    gameState: { playerCount: 3, humanPlayer: 'player2', money: 12500.5, gameTime: 3725.9 },
    buildings: [
      { owner: 'player1', type: 'powerPlant' },
      { owner: 'player2', type: 'powerPlant' },
      { owner: 'player2', type: 'oreRefinery' },
      { owner: 'player3', type: 'powerPlant' }
    ],
    mapTileState: [[{ type: 'land' }]]
  }
}

describe('save overview', () => {
  it('[U99941] reads the compact snapshot without expanding unrelated state', () => {
    const compact = encodeCompactSave(fixture)
    const deliberatelyUnreadableMap = compact.replace(/G\|[^\n]+/, 'G|not an expanded map')
    expect(summarizeSave(deliberatelyUnreadableMap)).toEqual({ playerCount: 3, buildingCount: 2, money: 12500.5, elapsed: 3725.9 })
  })

  it('[U99942] reads legacy nested JSON and object-state records', () => {
    for (const raw of [JSON.stringify({ ...fixture, state: JSON.stringify(fixture.state) }), JSON.stringify(fixture)]) {
      expect(summarizeSave(raw)).toEqual({ playerCount: 3, buildingCount: 2, money: 12500.5, elapsed: 3725.9 })
    }
  })

  it('[U99943] recognizes the old player alias, zeros and simulation-clock fallback', () => {
    const raw = { state: { gameState: { money: 0, simulationTime: 62500 }, buildings: [{ owner: 'player' }, { owner: 'player1' }, { owner: 'player2' }] } }
    expect(summarizeSave(raw)).toEqual({ playerCount: null, buildingCount: 2, money: 0, elapsed: 62.5 })
    expect(summarizeSave({ state: {} })).toEqual({ playerCount: null, buildingCount: null, money: null, elapsed: null })
  })

  it('[U99944] formats precise byte sizes and played hours without wrapping at 24 hours', () => {
    expect(formatSaveBytes(1536)).toBe('1.50 KiB (1,536 B)')
    expect(formatSaveBytes(0)).toBe('0 B')
    expect(formatSaveElapsed(90061.9)).toBe('25:01:01')
    expect(formatSaveElapsed(null)).toBe('Unavailable')
  })
})

import { describe, expect, it } from 'vitest'
import { encodeCompactSave } from '../../src/saveFormat.js'
import { parseSaveEditorSource, editableSaveState, buildEditedSave } from '../../src/ui/saveEditorFormat.js'

const state = {
  gameState: { money: 500, playerCount: 2, gameTime: 50, humanPlayer: 'player1' },
  mapGridTypes: [['land', 'water']],
  orePositions: [{ x: 0, y: 0 }],
  notes: { title: 'Untouched' }
}
const legacy = { label: 'Legacy', time: 12, state: JSON.stringify(state), metadata: { revision: 1 } }

describe('save editor formats', () => {
  it('[U99971] edits legacy JSON without losing protected legacy map fields or envelope metadata', () => {
    const source = parseSaveEditorSource(JSON.stringify(legacy))
    const editable = editableSaveState(source.state)
    expect(editable).not.toHaveProperty('mapGridTypes')
    expect(editable).not.toHaveProperty('orePositions')
    editable.gameState = { ...editable.gameState, money: 720 }
    editable.mapGridTypes = [['water']]
    const result = buildEditedSave(source, editable, 'Edited', 20)
    expect(result.metadata).toEqual(legacy.metadata)
    expect(JSON.parse(result.state)).toEqual({ ...state, gameState: { ...state.gameState, money: 720 } })
    expect(legacy.state).toBe(JSON.stringify(state))
  })

  it('[U99972] reads compact CFB2 sources without changing map tiles', () => {
    const mapTileState = [[{ type: 'land', ore: true }, { type: 'water' }]]
    const compact = encodeCompactSave({ label: 'Compact', time: 2, state: { ...state, mapTileState } })
    const source = parseSaveEditorSource(compact)
    const result = buildEditedSave(source, editableSaveState(source.state), 'Edited', 22)
    expect(JSON.parse(result.state).mapTileState).toEqual(mapTileState)
    expect(JSON.parse(result.state).gameState).toEqual(state.gameState)
  })

  it('[U99973] accepts a direct state JSON and rejects replay data, malformed or invalid saves', () => {
    expect(parseSaveEditorSource(JSON.stringify(state)).state).toEqual(state)
    expect(() => parseSaveEditorSource('not-json')).toThrow()
    expect(() => parseSaveEditorSource(JSON.stringify({ baselineState: state, commands: [] }))).toThrow()
    expect(() => parseSaveEditorSource(JSON.stringify({ state: { gameState: { mapTilesX: 1025 } } }))).toThrow()
    const source = parseSaveEditorSource(JSON.stringify(legacy))
    expect(() => buildEditedSave(source, { gameState: null }, 'Bad')).toThrow()
  })
})

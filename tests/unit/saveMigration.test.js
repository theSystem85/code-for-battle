import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { gunzipSync } from 'node:zlib'
import { builtinMissions } from '../../src/missions/index.js'
import { unpackBytes } from '../../src/saveEnvelope.js'
import { decodeSaveObject, encodeCompactSave } from '../../src/saveFormat.js'
import { validateSaveState } from '../../src/saveValidation.js'
import { migrateLiveState } from '../../src/gameStateMigrations.js'
import { GAME_STATE_SCHEMA_VERSION } from '../../src/gameStateSchema.js'

function receipt(bytes) {
  return { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}

test('[U99904] verifies all asset receipts, exact mission metadata and schema migration parity', () => {
  const { receipts } = JSON.parse(readFileSync('tests/fixtures/save-migration.json'))
  const manifest = JSON.parse(readFileSync('tests/fixtures/dev-scenarios/manifest.json'))
  const files = new Set(manifest.map(entry => 'tests/fixtures/dev-scenarios/' + entry.fixture))
  expect(receipts).toHaveLength(files.size + builtinMissions.length)
  for (const { file, stored, original, decoded, schema } of receipts) {
    const bytes = readFileSync(file)
    expect(receipt(bytes)).toEqual(stored)
    const raw = Buffer.from(unpackBytes(bytes))
    expect(receipt(raw)).toEqual(decoded)
    const gzip = bytes.subarray(9, -32)
    const save = JSON.parse(raw)
    if (files.delete(file)) expect(receipt(gzip)).toEqual(original)
    else expect(builtinMissions.find(m => m.id === save.id)).toEqual(save)
    const state = JSON.parse(save.state)
    validateSaveState(state)
    expect(state.schemaVersion ?? 1).toBe(schema)
    const legacy = JSON.parse(JSON.parse(gunzipSync(gzip)).state)
    const migrate = value => JSON.stringify(migrateLiveState(value, schema, GAME_STATE_SCHEMA_VERSION))
    expect(migrate(state) === migrate(legacy)).toBe(true)
  }
  expect(files.size).toBe(0)
})

test('[U99905] reads historical compact tables and rejects impossible expansions before cloning', () => {
  const legacy = JSON.parse(readFileSync('tests/fixtures/legacy/compact-v1.json'))
  const save = decodeSaveObject(legacy)
  expect(JSON.parse(save.state).gameState.money).toBe(42)
  const text = encodeCompactSave(save)
  expect(JSON.parse(decodeSaveObject(text).state).mapTileState).toEqual([[{ type: 'land' }]])
  for (const run of ['0*Infinity', '0*0', '1*1', '0*999999999', '0*0.1']) {
    expect(() => decodeSaveObject(text.replace('0*1', run))).toThrow()
  }
  legacy.state.map.runs[0][1] = Number.MAX_SAFE_INTEGER
  expect(() => decodeSaveObject(legacy)).toThrow()
  expect(() => decodeSaveObject("CFB2\nM|'x|1\nS|gameState|key\nR|:aInfinity%3A")).toThrow()
})

test('[U99906] refuses unsupported schemas, malformed grids and excessive nesting', () => {
  for (const state of [{ schemaVersion: 999 }, { mapTileState: [[1], []] }, { mapGridTypes: 'x' }]) {
    expect(() => validateSaveState({ gameState: {}, ...state })).toThrow()
  }
  expect(() => validateSaveState({ gameState: {}, nested: JSON.parse('['.repeat(130) + ']'.repeat(130)) })).toThrow()
})

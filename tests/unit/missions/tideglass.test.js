import { validateSaveState } from '../../../src/saveValidation.js'
import { Blob } from 'node:buffer'
import { describe, it, expect } from 'vitest'
import { chapters, chapterIndex } from '../../../src/missions/tideglass.js'
import { readChapter } from '../../../src/missions/tideglassAssets.js'
import { builtinMissions } from '../../../src/missions/index.js'
import { GAME_STATE_SCHEMA_VERSION } from '../../../src/gameStateSchema.js'
import { migrateLiveState } from '../../../src/gameStateMigrations.js'
import { readSaveText } from '../../../src/saveEnvelope.js'
import { readFileSync } from 'node:fs'
import clips from '../../../src/missions/tideglassClips.json'

describe('Tideglass', () => {
  it('[U99981] restores ten unique single-party worlds without completed objectives', () => {
    expect(new Set(chapters.map(c => c.title)).size).toBe(10)
    for (const [i, chapter] of chapters.entries()) {
      const raw = validateSaveState(readChapter(chapter.id).state)
      expect(raw.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION)
      const save = migrateLiveState(raw, raw.schemaVersion, GAME_STATE_SCHEMA_VERSION)
      expect(chapterIndex(save.gameState)).toBe(i)
      expect(save.mapGridTypes).toHaveLength(save.gameState.mapTilesY)
      const occupied = new Set()
      for (const b of save.buildings) {
        expect(b.owner).toBe('player1')
        for (let x = b.x; x < b.x + b.width; x++) {
          for (let y = b.y; y < b.y + b.height; y++) {
            expect(['land', 'street']).toContain(save.mapGridTypes[y][x])
            expect(occupied.has([x, y].join())).toBe(false)
            occupied.add([x, y].join())
          }
        }
      }
      for (const unit of save.units) {
        expect(unit.tileX).toBe(Math.floor((unit.x + 16) / 32))
        expect(unit.tileY).toBe(Math.floor((unit.y + 16) / 32))
        expect(occupied.has([unit.tileX, unit.tileY].join())).toBe(false)
      }
      expect(chapter.goals.every(([, test]) => test({ ...save.gameState, ...save }))).toBe(false)
    }
  })

  it('[U99982] accepts compressed and plain mission envelopes and preserves legacy identities', async() => {
    for (const { id } of chapters) {
      const bytes = readFileSync('src/missions/' + id + '.cfbz')
      const decoded = await readSaveText(new Blob([bytes]))
      expect(await readSaveText(new Blob([decoded]))).toEqual(decoded)
      expect(JSON.parse(decoded)).toEqual(readChapter(id))
      expect(readChapter(id).fileSizeBytes).toBe(bytes.length)
    }
    expect(builtinMissions[0].id).toBe('Mission_01')
    for (const mission of builtinMissions) expect(chapterIndex(JSON.parse(mission.state).gameState)).toBe(-1)
  })

  it('[U99983] refuses unfinished construction, foreign production and multi-party lookalikes', () => {
    const { gameState, buildings, units } = JSON.parse(readChapter(chapters[2].id).state)
    const world = { ...gameState, buildings, units }
    expect(chapterIndex({ ...gameState, playerCount: 2 })).toBe(-1)
    const mill = { type: 'oreRefinery', owner: 'player1', health: 1, constructionFinished: false }
    const truck = { type: 'harvester', owner: 'player2', health: 10 }
    buildings.push(mill)
    units.push(truck)
    const check = () => chapters[2].goals.map(([, test]) => test(world))
    expect(check()).toEqual([false, false])
    mill.constructionFinished = true
    truck.owner = 'player1'
    expect(check()).toEqual([true, true])
  })

  it('[U99984] maps both narrative cues in order to distinct local placeholders', () => {
    expect(clips.shots.map(s => s.id)).toEqual(chapters.flatMap(c => [c.id + '-a', c.id + '-b']))
    for (const shot of clips.shots) {
      expect(shot.path).toBe('/video/tideglass/' + shot.id + '.mp4')
      expect(shot.status).toBe('deferred')
    }
  })
})

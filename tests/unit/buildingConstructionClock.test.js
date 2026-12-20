import { describe, expect, it } from 'vitest'
import { advanceBuildingConstruction, getBuildingConstructionElapsed } from '../../src/game/buildingConstruction.js'

describe('building construction simulation clock', () => {
  it('[U07556] finishes offscreen exactly once after five simulation seconds without renderer updates', () => {
    const building = { constructionFinished: false, simulationConstructionStartedAt: 2000 }

    expect(getBuildingConstructionElapsed(building, 6999)).toBe(4999)
    expect(advanceBuildingConstruction(building, 6999)).toBe(false)
    expect(advanceBuildingConstruction(building, 7000)).toBe(true)
    expect(building.constructionFinished).toBe(true)
    expect(advanceBuildingConstruction(building, 9000)).toBe(false)
  })

  it('[U07557] does not age on repeated paused frames or replaying a legacy wall-clock timestamp', () => {
    const building = { constructionFinished: false, constructionStartTime: -100000 }
    expect(advanceBuildingConstruction(building, 2000)).toBe(false)
    expect(advanceBuildingConstruction(building, 2000)).toBe(false)
    expect(getBuildingConstructionElapsed(building, 2000)).toBe(0)
    expect(advanceBuildingConstruction(building, 7000)).toBe(true)
  })

  it('[U07558] preserves progress across a saved-state restore and leaves legacy completed structures alone', () => {
    const resumed = JSON.parse(JSON.stringify({ constructionFinished: false, simulationConstructionStartedAt: 2000 }))
    expect(getBuildingConstructionElapsed(resumed, 5000)).toBe(3000)
    expect(advanceBuildingConstruction(resumed, 7000)).toBe(true)
    const legacy = { type: 'powerPlant' }
    expect(advanceBuildingConstruction(legacy, 9000)).toBe(false)
    expect(legacy).toEqual({ type: 'powerPlant' })
  })
})

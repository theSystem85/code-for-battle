import { expect, it } from 'vitest'
import { buildingData } from '../../src/data/buildingData.js'
import { projectBuildingSourcePoint } from '../../src/rendering/buildingPerspective.js'
import { getProjectedBuildingSmokeSpots } from '../../src/rendering/buildingSmokeProjection.js'

it('[U14992] caches decorative source positions independently of backing density and old saved positions', () => {
  for (const type of ['powerPlant', 'oreRefinery', 'fireDepartment']) {
    const data = buildingData[type]
    const old = [{ scaledX: 800, scaledY: 900 }]
    const building = { type, width: data.width, height: data.height, cachedSmokeSpots: old }
    const before = { ...building }
    const points = getProjectedBuildingSmokeSpots(building, data)
    expect(points).toHaveLength(data.smokeSpots.length)
    for (let i = 0; i < points.length; i++) {
      const spot = data.smokeSpots[i]
      const p = projectBuildingSourcePoint(type, data.width * 32, data.height * 32, spot.x, spot.y)
      expect(points[i]).toEqual({ scaledX: p.x, scaledY: p.y })
    }
    expect(getProjectedBuildingSmokeSpots(building, data)).toBe(points)
    expect(building).toEqual(before)
    building.width += 1
    expect(getProjectedBuildingSmokeSpots(building, data)).not.toBe(points)
    building.width = NaN
    expect(getProjectedBuildingSmokeSpots(building, data)).toBeNull()
  }
})

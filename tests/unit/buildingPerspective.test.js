import { expect, it } from 'vitest'
import sharp from 'sharp'
import manifest from '../../public/images/prepared/sprite-manifest.json'
import { buildingPerspective, projectBuildingSourcePoint } from '../../src/rendering/buildingPerspective.js'
import { buildingData } from '../../src/data/buildingData.js'

it('[U14250] preserves every nontransparent source pixel and the same ground anchor across damage and DPR tiers', async() => {
  for (const [type, art] of Object.entries(buildingPerspective)) {
    const { crop, prepared, left, right, rear, front } = art
    const width = buildingData[type].width * 32
    const scale = width / (right - left)
    const renderedLeft = prepared.x * width + (left - crop.left) * scale
    const renderedRight = prepared.x * width + (right - crop.left) * scale
    expect(renderedRight - renderedLeft).toBeCloseTo(width)
    if (art.anchor) {
      const [x, y] = art.anchor
      // Preserve source landmarks rather than shifting the real service pad.
      expect(Math.abs(renderedLeft)).toBeLessThan(5)
      expect(prepared.x * width + (x - crop.left) * scale).toBeCloseTo(x / art.sourceSize * width)
      expect(width / 2 + prepared.y * width + (y - crop.top) * scale).toBeCloseTo(y / art.sourceSize * width)
    } else {
      expect(renderedLeft).toBeCloseTo(0)
      expect(prepared.y * width + ((rear + front) / 2 - crop.top) * scale).toBeCloseTo(0)
    }
    for (const layer of ['base', 'damaged']) {
      const entry = manifest.entries.find(e => e.id === `building:${type}:${layer}`)
      const source = sharp('public' + entry.source).extractChannel('alpha')
      const alpha = await source.clone().raw().toBuffer()
      const trimmed = await source.extract(crop).raw().toBuffer()
      const sum = (n, v) => n + v
      expect(trimmed.reduce(sum, 0), entry.id).toBe(alpha.reduce(sum, 0))
      for (const v of entry.variants) {
        expect(v.backingWidth).toBe(Math.round(crop.width * scale * v.density))
        expect(v.backingHeight).toBe(Math.round(crop.height * scale * v.density))
      }
    }
  }
})

it('[U14251] gives the tall tower more visible rise than the factory and low gas station', () => {
  const rise = (type, top) => {
    const art = buildingPerspective[type]
    return 96 * ((art.rear + art.front) / 2 - top) / (art.right - art.left) - 48
  }
  expect(rise('rocketLaunchBase', 6)).toBeCloseTo(88.62, 2)
  expect(rise('spaceshipFactory', 7)).toBeCloseTo(38.4)
  expect(rise('gasStation', 6)).toBeLessThan(4)
})


it('[U14252] preserves original registration for the fixed pivot assembly', () => {
  const type = 'teslaCoil'
  expect(buildingPerspective[type]).toBeUndefined()
  const data = buildingData[type]
  for (const layer of ['base', 'damaged']) {
    const entry = manifest.entries.find(e => e.id === `building:${type}:${layer}`)
    expect(entry.logicalWidth).toBe(data.width * 32)
    expect(entry.logicalHeight).toBe(data.height * 32)
  }
})

it('[U14990] keeps the exact existing visual source landmarks of anchored facilities', () => {
  for (const type of ['droneFactory', 'helipad', 'hospital', 'planeFactory', 'shipyard', 'vehicleFactory', 'vehicleWorkshop']) {
    const art = buildingPerspective[type]
    const [x, y] = art.anchor
    const { width, height } = buildingData[type]
    const point = projectBuildingSourcePoint(type, width * 32, height * 32, x, y)
    expect(point.x).toBeCloseTo(x * width * 32 / art.sourceSize)
    expect(point.y).toBeCloseTo(y * height * 32 / art.sourceSize)
  }
  const helipad = projectBuildingSourcePoint('helipad', 64, 64, 50, 88)
  expect(helipad.x).toBeCloseTo(25)
  expect(helipad.y).toBeCloseTo(44)
  const hospital = projectBuildingSourcePoint('hospital', 96, 96, 55, 43)
  expect(hospital.x).toBeCloseTo(27.5)
  expect(hospital.y).toBeCloseTo(21.5)
})

import { expect, it } from 'vitest'
import sharp from 'sharp'
import manifest from '../../public/images/prepared/sprite-manifest.json'
import { buildingPerspective } from '../../src/rendering/buildingPerspective.js'
import { buildingData } from '../../src/data/buildingData.js'

it('[U14250] preserves every nontransparent source pixel and the same ground anchor across damage and DPR tiers', async() => {
  for (const [type, art] of Object.entries(buildingPerspective)) {
    const { crop, prepared, left, right, rear, front } = art
    const width = buildingData[type].width * 32
    const scale = width / (right - left)
    expect(prepared.x * width + (left - crop.left) * scale).toBeCloseTo(0)
    expect(prepared.x * width + (right - crop.left) * scale).toBeCloseTo(width)
    expect(prepared.y * width + ((rear + front) / 2 - crop.top) * scale).toBeCloseTo(0)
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


it('[U14252] keeps the original sprite registration on anchored facilities and assemblies', () => {
  for (const type of ['droneFactory', 'fireDepartment', 'helipad', 'hospital', 'planeFactory',
    'powerPlant', 'oreRefinery', 'shipyard', 'teslaCoil', 'vehicleFactory', 'vehicleWorkshop']) {
    expect(buildingPerspective[type]).toBeUndefined()
    const data = buildingData[type]
    for (const layer of ['base', 'damaged']) {
      const entry = manifest.entries.find(e => e.id === `building:${type}:${layer}`)
      expect(entry.logicalWidth).toBe(data.width * 32)
      expect(entry.logicalHeight).toBe(data.height * 32)
    }
  }
})

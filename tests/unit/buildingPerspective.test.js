import { expect, it } from 'vitest'
import sharp from 'sharp'
import manifest from '../../public/images/prepared/sprite-manifest.json'
import { buildingPerspective, buildingHudArtBounds, projectBuildingSourcePoint } from '../../src/rendering/buildingPerspective.js'
import { buildingData } from '../../src/data/buildingData.js'

it('[U14250] preserves every nontransparent source pixel and the same ground anchor across damage and DPR tiers', async() => {
  for (const [type, art] of Object.entries(buildingPerspective)) {
    const { crop, prepared, left, right, rear, front } = art
    const width = buildingData[type].width * 32
    const scale = width * art.sourceScale
    const renderedLeft = prepared.x * width + (left - crop.left) * scale
    const renderedRight = prepared.x * width + (right - crop.left) * scale
    expect(renderedRight - renderedLeft).toBeCloseTo((right - left) * scale)
    if (art.marginWidth) {
      expect(prepared.x * width).toBeGreaterThanOrEqual(6 - 1e-8)
      expect((prepared.x + prepared.width) * width).toBeLessThanOrEqual(width - 6 + 1e-8)
    }
    if (art.anchor) {
      const [x, y] = art.anchor
      // Preserve source landmarks rather than shifting the real service pad.
      expect(prepared.x * width + (x - crop.left) * scale).toBeCloseTo(x / art.sourceSize * width)
      expect(width / 2 + prepared.y * width + (y - crop.top) * scale).toBeCloseTo(y / art.sourceSize * width)
    } else {
      if (!art.marginWidth) expect(renderedLeft).toBeCloseTo(0)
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
    return -projectBuildingSourcePoint(type, 96, 96, 0, top).y
  }
  expect(rise('rocketLaunchBase', 6)).toBeCloseTo(88.62, 2)
  expect(rise('spaceshipFactory', 7)).toBeGreaterThan(10)
  expect(rise('spaceshipFactory', 7)).toBeLessThan(rise('rocketLaunchBase', 6))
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


it('[U15271] bounds all prepared and raw calibrated building art by the same world-local HUD rectangle without touching the footprint', () => {
  for (const [type, art] of Object.entries(buildingPerspective)) {
    const { width, height } = buildingData[type]
    const building = { type, x: 8, y: 9, width, height }
    const before = { ...building }
    const w = width * 32, h = height * 32
    const hud = buildingHudArtBounds(building, w, h)
    const a = projectBuildingSourcePoint(type, w, h, art.crop.left, art.crop.top)
    const b = projectBuildingSourcePoint(type, w, h, art.crop.left + art.crop.width, art.crop.top + art.crop.height)
    expect(hud.x).toBeCloseTo(a.x)
    expect(hud.y).toBeCloseTo(a.y)
    expect(hud.x + hud.width).toBeCloseTo(b.x)
    expect(hud.y + hud.height).toBeCloseTo(b.y)
    expect(buildingHudArtBounds(building, w, h)).toBe(hud)
    expect(buildingHudArtBounds(building, w, h, true)).toEqual({ x: 0, y: 0, width: w, height: h })
    expect(building).toEqual(before)
  }
  expect(buildingHudArtBounds({ type: 'rocketLaunchBase' }, 96, 96).y).toBeLessThan(-80)
})

it('[U15272] provides a full 12px gap between adjacent ordinary prepared building images and HUD brackets stay outside the art', () => {
  for (const [type, art] of Object.entries(buildingPerspective)) {
    if (!art.marginWidth) continue
    const { width, height } = buildingData[type]
    const w = width * 32, h = height * 32
    const first = buildingHudArtBounds({ type }, w, h)
    const second = buildingHudArtBounds({ type }, w, h)
    expect(w + second.x - (first.x + first.width)).toBeGreaterThanOrEqual(12 - 1e-8)
    expect(first.x).toBeGreaterThanOrEqual(6 - 1e-8)
    expect(first.x + first.width).toBeLessThanOrEqual(w - 6 + 1e-8)
  }
})

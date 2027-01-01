import { buildingPerspective } from '../../src/rendering/buildingPerspective.js'
import { renderC5Airdrop } from '../../src/rendering/c5AirdropRenderer.js'
import { renderC5GalaxyWithImage } from '../../src/rendering/c5GalaxyImageRenderer.js'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  setNavalShadowOffsetX, setNavalShadowOffsetY, setNavalShadowOpacity, setNavalShadowsEnabled
} from '../../src/config.js'
import { navalUnitTypes } from '../../src/utils/navalUtils.js'
import { renderDestroyerWithImage } from '../../src/rendering/destroyerImageRenderer.js'
import { renderNavalFleetUnit, renderNavalUnitShadow } from '../../src/rendering/navalFleetImageRenderer.js'
import { renderSupplyShipWithImage } from '../../src/rendering/supplyShipImageRenderer.js'
import { PreparedSpriteRegistry } from '../../src/rendering/prepared/preparedSpriteRegistry.js'
import {
  AIRCRAFT_RESIZE_AUDIT_TAGS,
  classifyPreparedSpriteTransform,
  disposePreparedSpriteRegistry,
  drawPreparedSpriteCentered,
  getPreparedBuildingLayer,
  getPreparedSprite,
  getPreparedSpriteCacheKey,
  prepareSpriteRegistry,
  publishPreparedSpriteRegistry,
  setAircraftResizeAuditSink
} from '../../src/rendering/prepared/preparedSpritePipeline.js'
import { getJetRenderScale, getJetResizeAuditTag, LANDED_JET_SCALE } from '../../src/rendering/jetRenderScale.js'

function createPreparedSet(entries, density = 2, assetVersion = 'test-v1') {
  const manifest = { assetVersion, entries }
  const registry = new PreparedSpriteRegistry({
    assetGeneration: 1,
    density,
    byteBudget: 1024 * 1024
  })
  for (const entry of entries) {
    const sprite = {
      id: entry.id,
      assetVersion,
      density,
      image: { width: entry.backingWidth, height: entry.backingHeight },
      backingWidth: entry.backingWidth,
      backingHeight: entry.backingHeight,
      logicalWidth: entry.logicalWidth,
      logicalHeight: entry.logicalHeight,
      sourceWidth: entry.sourceWidth || 64,
      sourceHeight: entry.sourceHeight || 64,
      anchors: entry.anchors || {},
      audit: { prepared: true }
    }
    registry.register(
      getPreparedSpriteCacheKey(assetVersion, density, entry.id),
      sprite,
      { decodedBytes: entry.backingWidth * entry.backingHeight * 4 }
    )
  }
  return { registry, manifest, density }
}

function createCanvasContext() {
  return {
    globalAlpha: 1,
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    ellipse: vi.fn()
  }
}

afterEach(() => {
  setAircraftResizeAuditSink(null)
  disposePreparedSpriteRegistry()
})

describe('prepared sprite generation and registry', () => {
  it('[U03449] commits bounded WebP-85 variants with complete inventory metadata', async() => {
    const root = path.resolve(import.meta.dirname, '../..')
    const manifest = JSON.parse(await readFile(
      path.join(root, 'public/images/prepared/sprite-manifest.json'),
      'utf8'
    ))

    expect(manifest.webpQuality).toBe(85)
    expect(manifest.densities).toEqual([1, 2, 3])
    const damagedBuildingLayers = manifest.entries.filter(entry => entry.id.endsWith(':damaged')).length
    expect(manifest.inventory.entryCount).toBe(334 + navalUnitTypes.length + damagedBuildingLayers)
    const receiverLayers = manifest.entries.filter(entry => entry.id.startsWith('building:civilianReceiverStation:'))
    expect(receiverLayers.map(entry => entry.id)).toEqual([
      'building:civilianReceiverStation:base',
      'building:civilianReceiverStation:damaged'
    ])
    expect(receiverLayers.every(entry => entry.logicalWidth === 96 * buildingPerspective.civilianReceiverStation.prepared.width && entry.logicalHeight === 96 * buildingPerspective.civilianReceiverStation.prepared.height && entry.variants.length === 3)).toBe(true)
    expect(manifest.entries).toHaveLength(manifest.inventory.entryCount)
    expect(manifest.entries.every(entry =>
      entry.hasAlpha &&
      entry.alphaMode === 'straight' &&
      entry.logicalWidth > 0 &&
      entry.logicalHeight > 0 &&
      entry.variants.every(variant => variant.path.endsWith('.webp'))
    )).toBe(true)

    const turretLayers = manifest.entries.filter(entry => entry.id.startsWith('building:turretGun'))
    expect(turretLayers).toHaveLength(12)
    for (const entry of turretLayers) {
      for (const variant of entry.variants) {
        expect(entry.sourceWidth).toBeGreaterThanOrEqual(variant.backingWidth)
        expect(entry.sourceHeight).toBeGreaterThanOrEqual(variant.backingHeight)
      }
    }

    const apacheBodies = manifest.entries.filter(entry => entry.id.startsWith('aircraft:apache:body:'))
    expect(apacheBodies).toHaveLength(48 * 5)
    expect(new Set(apacheBodies.flatMap(entry => entry.variants.map(variant => variant.path))).size).toBe(3)

    const uniquePaths = new Set(manifest.entries.flatMap(entry => entry.variants.map(variant => variant.path)))
    await Promise.all([...uniquePaths].map(assetPath =>
      stat(path.join(root, 'public', assetPath.replace(/^\//, '')))
    ))
  })

  it('[U07410] prepares ship shadow masks from the same source and at the same geometry as each hull', async() => {
    const manifest = JSON.parse(await readFile(
      path.resolve(import.meta.dirname, '../../public/images/prepared/sprite-manifest.json'),
      'utf8'
    ))
    for (const type of navalUnitTypes) {
      const hull = manifest.entries.find(entry => entry.id === `naval:${type}:hull`)
      const mask = manifest.entries.find(entry => entry.id === `effect:${type}:shadow`)
      expect(mask).toMatchObject({
        source: hull.source,
        logicalWidth: hull.logicalWidth,
        logicalHeight: hull.logicalHeight,
        hasAlpha: true
      })
      expect(mask.variants.map(({ backingWidth, backingHeight }) => [backingWidth, backingHeight]))
        .toEqual(hull.variants.map(({ backingWidth, backingHeight }) => [backingWidth, backingHeight]))
    }
  })

  it.each(navalUnitTypes)('[U07411] draws the cached %s shadow at the hull rotation with a fixed offset', type => {
    const geometry = { logicalWidth: 24, logicalHeight: 112, backingWidth: 48, backingHeight: 224 }
    const maskId = `effect:${type}:shadow`
    publishPreparedSpriteRegistry(createPreparedSet([
      { id: `naval:${type}:hull`, ...geometry },
      { id: maskId, ...geometry }
    ]))
    const mask = getPreparedSprite(maskId)
    const shadowCtx = createCanvasContext()
    const hullRenderer = type === 'destroyer' ? renderDestroyerWithImage
      : type === 'supplyShip' ? renderSupplyShipWithImage : renderNavalFleetUnit
    const unit = { type }
    for (const direction of [0, Math.PI]) {
      unit.direction = direction
      const hullCtx = createCanvasContext()
      hullRenderer(hullCtx, unit, 90, 110)
      renderNavalUnitShadow(shadowCtx, unit, 90, 110)
      expect(shadowCtx.rotate).toHaveBeenLastCalledWith(hullCtx.rotate.mock.lastCall[0])
      expect(shadowCtx.translate).toHaveBeenLastCalledWith(96, 118)
      expect(shadowCtx.scale).toHaveBeenLastCalledWith(...hullCtx.scale.mock.lastCall)
      expect(shadowCtx.drawImage).toHaveBeenLastCalledWith(mask.image, -24, -112)
    }
    expect(shadowCtx.drawImage).toHaveBeenCalledTimes(2)
  })

  it('[U07412] applies live ship shadow settings and skips disabled, transparent, or submerged shadows', () => {
    const geometry = { logicalWidth: 24, logicalHeight: 112, backingWidth: 48, backingHeight: 224 }
    publishPreparedSpriteRegistry(createPreparedSet([{ id: 'effect:submarine:shadow', ...geometry }]))
    const ctx = createCanvasContext()
    const unit = { type: 'submarine', depthState: 'surfaced' }
    try {
      setNavalShadowOffsetX(-9)
      setNavalShadowOffsetY(4)
      setNavalShadowOpacity(0.4)
      ctx.globalAlpha = 0.5
      renderNavalUnitShadow(ctx, unit, 16, 16)
      expect(ctx.translate).toHaveBeenLastCalledWith(7, 20)
      expect(ctx.globalAlpha).toBe(0.2)

      setNavalShadowsEnabled(false)
      renderNavalUnitShadow(ctx, unit, 16, 16)
      setNavalShadowsEnabled(true)
      setNavalShadowOpacity(0)
      renderNavalUnitShadow(ctx, unit, 16, 16)
      setNavalShadowOpacity(0.4)
      unit.depthState = 'submerged'
      renderNavalUnitShadow(ctx, unit, 16, 16)
      expect(ctx.drawImage).toHaveBeenCalledTimes(1)
    } finally {
      setNavalShadowsEnabled(true)
      setNavalShadowOffsetX(6)
      setNavalShadowOffsetY(8)
      setNavalShadowOpacity(0.25)
    }
  })

  it('[U03450] materializes a nonstandard density before publication and accounts disposal bytes', async() => {
    const closed = vi.fn()
    const manifest = {
      schemaVersion: 1,
      assetVersion: 'density-test',
      entries: [{
        id: 'unit:test:base',
        source: '/source.webp',
        sourceWidth: 10,
        sourceHeight: 20,
        logicalWidth: 10,
        logicalHeight: 20,
        hasAlpha: true,
        alphaMode: 'straight',
        anchors: {},
        states: ['base'],
        variants: [
          { density: 1, path: '/one.webp', backingWidth: 10, backingHeight: 20 },
          { density: 2, path: '/two.webp', backingWidth: 20, backingHeight: 40 }
        ]
      }]
    }
    const fakeImage = {
      naturalWidth: 10,
      naturalHeight: 20,
      width: 10,
      height: 20,
      decode: vi.fn(async() => {})
    }
    const preparedPromise = prepareSpriteRegistry({
      density: 1.25,
      byteBudget: 10_000,
      fetchImpl: vi.fn(async() => ({ ok: true, json: async() => manifest })),
      imageFactory: () => {
        const image = { ...fakeImage }
        Object.defineProperty(image, 'src', {
          set() { globalThis.queueMicrotask(() => image.onload()) }
        })
        return image
      },
      createBitmap: vi.fn(async(_image, options) => ({
        width: options.resizeWidth,
        height: options.resizeHeight,
        close: closed
      }))
    })
    const prepared = await preparedPromise

    expect(prepared.decodedBytes).toBe(13 * 25 * 4)
    publishPreparedSpriteRegistry(prepared)
    expect(getPreparedSprite('unit:test:base')).toMatchObject({
      backingWidth: 13,
      backingHeight: 25,
      density: 1.25
    })
    disposePreparedSpriteRegistry()
    expect(closed).toHaveBeenCalledOnce()
  })

  it('[U03451] exposes allocation-free sprite and building-layer lookups after publication', () => {
    publishPreparedSpriteRegistry(createPreparedSet([{
      id: 'building:powerPlant:base',
      logicalWidth: 96,
      logicalHeight: 96,
      backingWidth: 192,
      backingHeight: 192
    }]))
    const first = getPreparedBuildingLayer('powerPlant')
    expect(getPreparedBuildingLayer('powerPlant')).toBe(first)
    expect(getPreparedSprite('building:powerPlant:base')).toBe(first)
  })

  it('[U03452] uses native three-argument draws under the complete backing transform', () => {
    const sprite = {
      id: 'unit:test:base',
      image: {},
      logicalWidth: 32,
      logicalHeight: 16,
      backingWidth: 64,
      backingHeight: 32,
      audit: { prepared: true }
    }
    const context = createCanvasContext()
    drawPreparedSpriteCentered(context, sprite, 20, 30)

    expect(context.scale).toHaveBeenCalledWith(0.5, 0.5)
    expect(context.drawImage).toHaveBeenCalledWith(sprite.image, -32, -16)
    expect(classifyPreparedSpriteTransform({ a: 1, b: 0, c: 0, d: 1 }, sprite).native).toBe(true)
    expect(classifyPreparedSpriteTransform({ a: 1.25, b: 0, c: 0, d: 1.25 }, sprite).native).toBe(false)
  })
})

describe('prepared aircraft rendering states', () => {
  it('[U03453] keeps ground and flight sizes stable and tags only real transitions', () => {
    const grounded = { airstripId: 'a', flightState: 'grounded', altitude: 0, maxAltitude: 128, f22State: 'parked' }
    const flight = { airstripId: 'a', flightState: 'airborne', altitude: 64, maxAltitude: 128, f22State: 'airborne' }
    const takeoff = { airstripId: 'a', flightState: 'takeoff', altitude: 64, maxAltitude: 128, f22State: 'liftoff' }
    const landing = { carrierId: 'c', flightState: 'landing', altitude: 64, maxAltitude: 128 }
    const carrierTaxi = {
      carrierId: 'c',
      flightState: 'takingOff',
      altitude: 0,
      maxAltitude: 128,
      carrierOperation: { state: 'launch_taxi', carrierId: 'c' }
    }

    expect(getJetRenderScale(grounded)).toBe(LANDED_JET_SCALE)
    expect(getJetRenderScale(flight)).toBe(1)
    expect(getJetResizeAuditTag(flight)).toBeNull()
    expect(getJetRenderScale(carrierTaxi)).toBe(LANDED_JET_SCALE)
    expect(getJetResizeAuditTag(carrierTaxi)).toBeNull()
    expect(getJetResizeAuditTag(takeoff)).toBe(AIRCRAFT_RESIZE_AUDIT_TAGS.TAKEOFF)
    expect(getJetResizeAuditTag(landing)).toBe(AIRCRAFT_RESIZE_AUDIT_TAGS.LANDING)
    expect(getJetRenderScale(takeoff)).toBe((LANDED_JET_SCALE + 1) / 2)
  })

  it('[U03454] renders stable F35 art natively and reports an authorized takeoff resize', async() => {
    publishPreparedSpriteRegistry(createPreparedSet([
      {
        id: 'aircraft:f35:ground',
        logicalWidth: 31.68,
        logicalHeight: 31.68,
        backingWidth: 64,
        backingHeight: 64
      },
      {
        id: 'aircraft:f35:flight',
        logicalWidth: 42.24,
        logicalHeight: 42.24,
        backingWidth: 84,
        backingHeight: 84
      }
    ]))
    const audit = vi.fn()
    setAircraftResizeAuditSink(audit)
    const { renderF35WithImage } = await import('../../src/rendering/f35ImageRenderer.js')
    const context = createCanvasContext()

    expect(renderF35WithImage(context, {
      airstripId: 'strip',
      flightState: 'grounded',
      manualFlightState: 'auto',
      direction: 0,
      altitude: 0,
      maxAltitude: 128
    }, 100, 100)).toBe(true)
    expect(audit).not.toHaveBeenCalled()
    expect(context.drawImage.mock.calls.at(-1)).toHaveLength(3)

    expect(renderF35WithImage(context, {
      airstripId: 'strip',
      flightState: 'takeoff',
      manualFlightState: 'takeoff',
      direction: 0,
      altitude: 64,
      maxAltitude: 128
    }, 100, 100)).toBe(true)
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({
      id: 'aircraft:f35:flight',
      tag: AIRCRAFT_RESIZE_AUDIT_TAGS.TAKEOFF
    }))
  })
})

it('[U07319] draws the prepared Galaxy at native size on the ground and audits resizing during climb', () => {
  publishPreparedSpriteRegistry(createPreparedSet([
    { id: 'aircraft:c5Galaxy:ground', logicalWidth: 84, logicalHeight: 84, backingWidth: 168, backingHeight: 168 },
    { id: 'aircraft:c5Galaxy:flight', logicalWidth: 112, logicalHeight: 112, backingWidth: 224, backingHeight: 224 }
  ]))
  const ctx = createCanvasContext()
  const audit = vi.fn()
  setAircraftResizeAuditSink(audit)
  expect(renderC5GalaxyWithImage(ctx, { flightState: 'grounded', altitude: 0 }, 60, 60)).toBe(true)
  expect(ctx.scale).toHaveBeenLastCalledWith(0.5, 0.5)
  expect(audit).not.toHaveBeenCalled()
  expect(renderC5GalaxyWithImage(ctx, { flightState: 'climb', altitude: 72, maxAltitude: 144 }, 60, 60)).toBe(true)
  expect(audit).toHaveBeenCalledWith({ id: 'aircraft:c5Galaxy:flight', scale: 0.875, tag: AIRCRAFT_RESIZE_AUDIT_TAGS.TAKEOFF })
})

it('[U07320] draws four prepared canopies with four suspension lines per canopy', () => {
  publishPreparedSpriteRegistry(createPreparedSet([
    { id: 'effect:c5:parachute', logicalWidth: 18, logicalHeight: 9, backingWidth: 36, backingHeight: 18 }
  ]))
  const ctx = createCanvasContext()
  renderC5Airdrop(ctx, { altitude: 72, direction: 0, c5Drop: { altitude: 144, windX: 0, windY: 0 } }, 60, 60)
  expect(ctx.drawImage).toHaveBeenCalledTimes(4)
  expect(ctx.moveTo).toHaveBeenCalledTimes(16)
  expect(ctx.lineTo).toHaveBeenCalledTimes(16)
  const canopyScale = ctx.scale.mock.calls.at(-1)
  expect(canopyScale[0]).toBeGreaterThan(1)
  expect(canopyScale[1]).toBeGreaterThan(0.5)
  const canopyYs = ctx.translate.mock.calls.map(call => call[1]).filter(y => y !== 60)
  expect(canopyYs.length).toBe(4)
  expect(Math.max(...canopyYs) - Math.min(...canopyYs)).toBeGreaterThan(8)
  expect(Math.max(...canopyYs)).toBeLessThan(60)
  expect(Math.min(...canopyYs)).toBeGreaterThan(60 - 40)
})

it('[U07453] paints every suspension line before the canopies so the fabric covers the strings', () => {
  publishPreparedSpriteRegistry(createPreparedSet([
    { id: 'effect:c5:parachute', logicalWidth: 18, logicalHeight: 9, backingWidth: 36, backingHeight: 18 }
  ]))
  const order = []
  const ctx = createCanvasContext()
  ctx.stroke.mockImplementation(() => order.push('line'))
  ctx.drawImage.mockImplementation(() => order.push('canopy'))
  renderC5Airdrop(ctx, { c5Drop: { windX: 0, windY: 0 } }, 60, 60)
  expect(order).toEqual(['line', 'line', 'line', 'line', 'canopy', 'canopy', 'canopy', 'canopy'])
})

it('[U07325] draws the prepared airborne silhouette below the Galaxy at the same heading', () => {
  publishPreparedSpriteRegistry(createPreparedSet([
    { id: 'aircraft:c5Galaxy:flight', logicalWidth: 112, logicalHeight: 112, backingWidth: 224, backingHeight: 224 },
    { id: 'effect:c5:shadow:4', logicalWidth: 90.72, logicalHeight: 90.72, backingWidth: 181, backingHeight: 181 }
  ]))
  const ctx = createCanvasContext()
  const direction = 0.8
  renderC5GalaxyWithImage(ctx, { flightState: 'airborne', direction, altitude: 144, maxAltitude: 144 }, 60, 60)
  expect(ctx.drawImage).toHaveBeenCalledTimes(2)
  expect(ctx.drawImage.mock.calls[0][0].width).toBe(181)
  expect(ctx.drawImage.mock.calls[1][0].width).toBe(224)
  expect(ctx.rotate.mock.calls).toEqual([[direction + Math.PI / 2], [direction + Math.PI / 2]])
})

it('[U09860] prepares the selected Zippo map image and independent visual layers at one tile logical length', async() => {
  const root = path.resolve(import.meta.dirname, '../..')
  const manifest = JSON.parse(await readFile(path.join(root, 'public/images/prepared/sprite-manifest.json'), 'utf8'))
  const entry = manifest.entries.find(sprite => sprite.id === 'unit:flareTank:base')
  expect(entry.source).toBe('/images/map/units/flare_tank.webp')
  expect(entry.logicalHeight).toBe(32)
  expect(entry.logicalWidth).toBeCloseTo(16.69, 1)
  expect(entry.hasAlpha).toBe(true)
  expect(entry.variants.map(variant => variant.backingHeight)).toEqual([32, 64, 96])
  const wagon = manifest.entries.find(sprite => sprite.id === 'unit:flareTank:wagon')
  const turret = manifest.entries.find(sprite => sprite.id === 'unit:flareTank:turret')
  expect(wagon.logicalHeight).toBe(32)
  expect(wagon.anchors.upperArtworkMount.x).toBeCloseTo(wagon.logicalWidth / 2)
  expect(turret.hasAlpha).toBe(true)
  expect(turret.anchors.artworkPivot.y).toBeGreaterThan(0)
  expect(turret.logicalHeight).toBeLessThan(wagon.logicalHeight)
})

it('[U09862] draws the Zippo hull and top artwork using independent existing display angles', async() => {
  const { drawZippoMapLayers } = await import('../../src/rendering/zippoMapVisual.js')
  publishPreparedSpriteRegistry(createPreparedSet([
    { id: 'unit:flareTank:wagon', logicalWidth: 17, logicalHeight: 32, backingWidth: 34, backingHeight: 64,
      anchors: { upperArtworkMount: { x: 8.5, y: 14 } } },
    { id: 'unit:flareTank:turret', logicalWidth: 12, logicalHeight: 14, backingWidth: 24, backingHeight: 28,
      anchors: { artworkPivot: { x: 6, y: 6 } } }
  ]))
  const ctx = createCanvasContext()
  const unit = { type: 'flareTank', direction: Math.PI / 2, turretDirection: Math.PI }
  const wagon = getPreparedSprite('unit:flareTank:wagon')
  const turret = getPreparedSprite('unit:flareTank:turret')
  expect(drawZippoMapLayers(ctx, unit, wagon, turret)).toBe(true)
  expect(ctx.drawImage).toHaveBeenCalledTimes(2)
  expect(ctx.rotate.mock.calls).toEqual([[Math.PI / 2]])
  expect(unit.direction).toBe(Math.PI / 2)
  expect(unit.turretDirection).toBe(Math.PI)
})

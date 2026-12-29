import { EffectsRenderer } from '../../src/rendering/effectsRenderer.js'
import { LARGE_EXPLOSION_VISUAL_RADIUS, UNIT_PROPERTIES } from '../../src/config.js'
import { deterministicRNG } from '../../src/network/deterministicRandom.js'
import { describe, expect, it, vi } from 'vitest'
import { ImpactVfx, createImpactVisual, resolveExplosionVisualRadius, selectImpactProfile, MAX_IMPACT_PARTICLES, MOBILE_IMPACT_PARTICLES, isLowImpactQuality } from '../../src/rendering/vfx/impactVfx.js'

const explosion = (profile = 'blasty', seed = 123) => ({ x: 100, y: 100, startTime: 0, maxRadius: 40, impactProfile: profile, impactAngle: Math.PI, impactSurface: 'unit', visualSeed: seed })
const context = () => ({
  globalAlpha: 0.7, globalCompositeOperation: 'source-over', fillStyle: 'red', strokeStyle: 'blue', lineWidth: 3,
  save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), fillRect: vi.fn(),
  drawImage: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), ellipse: vi.fn(), fill: vi.fn(),
  moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
  createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() }))
})

describe('impact visuals', () => {
  it.each([false, true])('[U99985] stages one howitzer flash and separating dust at low detail %s', lowEnd => {
    const renderer = new EffectsRenderer()
    const ctx = { ...context(), canvas: { width: 400, height: 400 } }
    const event = createImpactVisual(100, 100, 0, 40, { type: 'howitzer' }, null, 'ground')
    event.visualSeed = 123
    const state = { simulationTime: 100, lowEnd, explosions: [event] }
    const scroll = { x: 0, y: 0 }
    renderer.renderExplosions(ctx, state, scroll)
    expect(ctx.createRadialGradient).not.toHaveBeenCalled()
    expect(ctx.arc).not.toHaveBeenCalled()
    const radial = () => ctx.scale.mock.calls.filter(([x, y]) => x === y && x > 20)
    expect(radial()).toHaveLength(2)
    expect(radial()[0][0]).toBeGreaterThan(radial()[1][0])
    ctx.translate.mockClear()
    ctx.scale.mockClear()
    ctx.arc.mockClear()
    ctx.ellipse.mockClear()
    state.simulationTime = 500
    renderer.renderExplosions(ctx, state, scroll)
    expect(renderer.impactVfx.cursor).toBe(lowEnd ? 9 : 24)
    expect(ctx.arc).not.toHaveBeenCalled()
    const dust = ctx.translate.mock.calls.filter((_, i) => ctx.scale.mock.calls[i][0] > 6)
    expect(dust.some(([x]) => x < 85)).toBe(true)
    expect(dust.some(([x]) => x > 115)).toBe(true)
    expect(selectImpactProfile('artilleryTurret')).toBe('default')
  })
  it('[U99997] expands the prepared leading crest before starting the bloom without allocating frame gradients', () => {
    const pool = new ImpactVfx()
    const ctx = context()
    const event = { ...explosion('howitzer'), impactSurface: 'ground' }
    pool.emit(event, 0, false)
    const radialScales = age => {
      ctx.scale.mockClear()
      pool.render(ctx, {}, { x: 0, y: 0 }, age, 400, 400)
      return ctx.scale.mock.calls.filter(([x, y]) => x === y && x > 10).map(([x]) => x)
    }
    const leading = radialScales(15)
    const expanded = radialScales(48)
    expect(leading).toHaveLength(1)
    expect(expanded).toHaveLength(1)
    expect(expanded[0]).toBeGreaterThan(leading[0])
    expect(radialScales(100)).toHaveLength(2)
    expect(radialScales(130)).toHaveLength(1)
    expect(ctx.createRadialGradient).not.toHaveBeenCalled()
    expect(pool.cursor).toBe(24)
  })
  it('[U07050] separates tank-impact visual radius from gameplay splash radius', () => {
    expect(resolveExplosionVisualRadius(256, { type: 'tank-v2' }, { projectileType: 'shell' }))
      .toBe(LARGE_EXPLOSION_VISUAL_RADIUS * 0.5)
    expect(resolveExplosionVisualRadius(256, { type: 'rocketTank' }, { projectileType: 'rocket' }))
      .toBe(256)
    expect(resolveExplosionVisualRadius(256, { type: 'tank-v2' }, { projectileType: 'shell' }, { visualRadius: 72 }))
      .toBe(72)
  })
  it.each(['tank', 'tank_v1', 'tank-v2', 'tank-v3'])('[U02043] selects blasty for %s', type => {
    expect(selectImpactProfile(type)).toBe('blasty')
  })
  it.each(['lightTank', 'm2', 'bradley', 'm2Bradley', 'bradleyM2'])('[U02044] selects sparky for %s', type => {
    expect(selectImpactProfile(type)).toBe('sparky')
  })
  it('[U02045] uses shooter profile for generic shells, actual travel direction and collision surface', () => {
    const projectile = { vx: 0, vy: 2, originType: 'shell', target: { width: 2 } }
    const visual = createImpactVisual(50, 60, 0, 64, { type: 'tank-v2' }, projectile, 'ground')
    expect(visual.impactProfile).toBe('blasty')
    expect(visual.impactAngle).toBeCloseTo(Math.PI * 1.5)
    expect(visual.impactSurface).toBe('ground')
    expect(projectile).toEqual({ vx: 0, vy: 2, originType: 'shell', target: { width: 2 } })
    expect(selectImpactProfile('unknown')).toBe('default')
  })
  it('[U02046] reads the configured profile and resolves actual Bradley projectile and shooter IDs', () => {
    for (const type of ['tank', 'tank_v1', 'tank-v2', 'tank-v3', 'lightTank']) {
      expect(selectImpactProfile(type)).toBe(UNIT_PROPERTIES[type].impactVfxProfile)
    }
    expect(UNIT_PROPERTIES.tank).toBe(UNIT_PROPERTIES.tank_v1)
    expect(Object.keys(UNIT_PROPERTIES)).not.toContain('tank')
    expect(createImpactVisual(0, 0, 0, 40, null, { originType: 'lightTank' }).impactProfile).toBe('sparky')
    expect(createImpactVisual(0, 0, 0, 40, { type: 'lightTank' }, { originType: 'shell' }).impactProfile).toBe('sparky')
  })
  it('[U02047] maintains a bright tank body beyond 300 ms at more than twice the old radius', () => {
    const pool = new ImpactVfx()
    pool.emit(explosion(), 0, false)
    const flash = pool.particles.find(p => p.kind === 4 && p.life)
    expect(flash.life).toBe(400)
    expect(flash.size).toBeGreaterThan(80)
    const ctx = context()
    pool.render(ctx, {}, { x: 0, y: 0 }, 310, 200, 200)
    expect(ctx.arc.mock.calls.some(call => call[2] > 80)).toBe(true)
  })
  it('[U07207] composites the orange flash in one draw while retaining its band opacity and additive core', () => {
    const pool = new ImpactVfx()
    const ctx = context()
    pool.emit(explosion(), 0, false)
    const draws = []
    ctx.fill.mockImplementation(() => draws.push([ctx.fillStyle, ctx.globalAlpha, ctx.globalCompositeOperation]))

    pool.render(ctx, {}, { x: 0, y: 0 }, 300, 200, 200)

    expect(ctx.createRadialGradient).toHaveBeenCalledTimes(1)
    const gradient = ctx.createRadialGradient.mock.results[0].value
    const stops = gradient.addColorStop.mock.calls
    expect(stops[0][0]).toBe(1 / 8)
    expect(Number(stops[0][1].match(/,([^,]+)\)$/)[1])).toBeCloseTo(1 - 0.91 ** 8)
    expect(stops.at(-1)[0]).toBe(7 / 8)
    expect(Number(stops.at(-1)[1].match(/,([^,]+)\)$/)[1])).toBeCloseTo(0.09)
    expect(draws.filter(([style]) => style === gradient)).toEqual([[gradient, 1, 'source-over']])
    expect(draws[1]).toEqual(['#fff4bc', 0.5, 'lighter'])
  })
  it('[U02048] adds scorch, dirt and more dust on ground, with more sparks on metal', () => {
    for (const profile of ['sparky', 'blasty']) {
      const ground = new ImpactVfx()
      const metal = new ImpactVfx()
      ground.emit({ ...explosion(profile), impactSurface: 'ground' }, 0, false)
      metal.emit(explosion(profile), 0, false)
      const count = (pool, kind) => pool.particles.filter(p => p.life && p.kind === kind).length
      expect(count(ground, 5)).toBe(1)
      expect(count(metal, 5)).toBe(0)
      expect(count(ground, 3)).toBeGreaterThan(count(metal, 3))
      expect(count(metal, 0)).toBeGreaterThan(count(ground, 0))
    }
  })
  it('[U02049] reuses preallocated slots under sustained overload and emits each impact only once', () => {
    const pool = new ImpactVfx()
    const slots = pool.particles.slice()
    const exp = explosion()
    pool.emit(exp, 0, false)
    const cursor = pool.cursor
    pool.emit(exp, 5, false)
    expect(pool.cursor).toBe(cursor)
    for (let i = 0; i < 1000; i++) pool.emit(explosion(), 0, false)
    expect(pool.particles).toHaveLength(MAX_IMPACT_PARTICLES)
    pool.particles.forEach((slot, i) => expect(slot).toBe(slots[i]))
  })
  it('[U02050] keeps M2 small and sparky, with no smoke, debris or fireball particles', () => {
    const pool = new ImpactVfx()
    pool.emit(explosion('sparky'), 0, false)
    const active = pool.particles.filter(p => p.life > 0)
    expect(active.length).toBeGreaterThanOrEqual(25)
    expect(active.every(p => p.kind === 0 || p.kind === 4)).toBe(true)
    expect(active.every(p => p.life <= 400)).toBe(true)
    expect(active.find(p => p.kind === 4).size).toBeLessThanOrEqual(4)
    expect(active.filter(p => p.kind === 0).every(p => p.vx < 0)).toBe(true)
  })
  it('[U02051] varies tank smoke, debris, size and timing from the visual seed', () => {
    const a = new ImpactVfx()
    const b = new ImpactVfx()
    a.emit(explosion('blasty', 341), 0, false)
    b.emit(explosion('blasty', 892), 0, false)
    expect(a.particles).not.toEqual(b.particles)
    expect(a.particles.some(p => p.kind === 3 && p.life > 850)).toBe(true)
    expect(a.particles.some(p => p.kind === 1 && p.life > 0)).toBe(true)
    expect(a.particles.some(p => p.kind === 2 && p.life > 0)).toBe(true)
  })
  it('[U02052] widens sparks on ground relative to hard surfaces', () => {
    const ground = new ImpactVfx()
    const metal = new ImpactVfx()
    ground.emit({ ...explosion('sparky'), impactSurface: 'ground' }, 0, false)
    metal.emit(explosion('sparky'), 0, false)
    const angles = pool => pool.particles.filter(p => p.life && p.kind === 0).map(p => Math.abs(Math.atan2(-p.vy, -p.vx)))
    expect(Math.max(...angles(ground))).toBeGreaterThan(0.6)
    expect(angles(ground).every(angle => angle <= 1.3)).toBe(true)
    expect(angles(metal).every(angle => angle <= 0.6)).toBe(true)
  })
  it('[U02053] scales mobile counts, suppresses the pulse, expires and culls particles, and restores canvas state', () => {
    const pool = new ImpactVfx()
    const ctx = context()
    for (let i = 0; i < 100; i++) pool.emit(explosion(), 0, true)
    expect(pool.particles.filter(p => p.life > 0).length).toBeLessThanOrEqual(MOBILE_IMPACT_PARTICLES)
    pool.render(ctx, { lowEnd: true }, { x: 0, y: 0 }, 60, 200, 200)
    expect(ctx.drawImage).not.toHaveBeenCalled()
    expect(ctx.globalAlpha).toBe(0.7)
    expect(ctx.globalCompositeOperation).toBe('source-over')
    expect(ctx.fillStyle).toBe('red')
    ctx.fill.mockClear()
    pool.render(ctx, {}, { x: 1000, y: 1000 }, 80, 200, 200)
    expect(ctx.fill).not.toHaveBeenCalled()
    pool.render(ctx, {}, { x: 0, y: 0 }, 1600, 200, 200)
    expect(ctx.fill).not.toHaveBeenCalled()
    expect(isLowImpactQuality({ graphicsQuality: 'low' })).toBe(true)
  })
  it('[U02054] does not consume gameplay randomness', () => {
    const before = deterministicRNG.getState()
    const pool = new ImpactVfx()
    const exp = createImpactVisual(50, 50, 0, 32, { type: 'tank' })
    pool.emit(exp, 0, false)
    pool.render(context(), {}, { x: 0, y: 0 }, 80, 200, 200)
    expect(deterministicRNG.getState()).toEqual(before)
  })
  it('[U02055] replays looping fixtures and clears pooled history on simulation rewind', () => {
    const pool = new ImpactVfx()
    const exp = { ...explosion(), loop: true, duration: 500 }
    pool.beginFrame(0)
    pool.emit(exp, 0, false)
    const firstCount = pool.cursor
    pool.beginFrame(550)
    pool.emit(exp, 550, false)
    expect(pool.cursor).toBe(firstCount * 2)
    pool.beginFrame(0)
    expect(pool.particles.every(p => p.life === 0)).toBe(true)
    pool.emit(exp, 0, false)
    expect(pool.cursor).toBe(firstCount * 3)
  })
  it('[U02056] shares an idempotent final-density gradient and swaps it only during preparation', () => {
    const pool = new ImpactVfx()
    const sprite = pool.prepare(2)
    expect(sprite.width).toBe(96)
    expect(pool.prepare(2)).toBe(sprite)
    const other = new ImpactVfx()
    const next = pool.prepare(2)
    expect(other.flash).toBe(next)
    expect(pool.prepare(5)).toBeNull()
    pool.prepare(1)
  })
  it.each(['blasty', 'sparky', 'default'])('[U02057] never strokes a circle for %s', profile => {
    const pool = new ImpactVfx()
    const ctx = context()
    let circleInPath = false
    ctx.beginPath.mockImplementation(() => { circleInPath = false })
    ctx.arc.mockImplementation(() => { circleInPath = true })
    ctx.stroke.mockImplementation(() => { expect(circleInPath).toBe(false) })
    pool.emit(explosion(profile), 0, false)
    pool.render(ctx, {}, { x: 0, y: 0 }, 80, 200, 200)
    expect(ctx.drawImage).not.toHaveBeenCalled()
    expect(ctx.arc).toHaveBeenCalled()
    expect(ctx.stroke).toHaveBeenCalled()
  })
  it('[U02058] does not reveal pooled particles through fog', () => {
    const pool = new ImpactVfx()
    const ctx = context()
    pool.emit(explosion(), 0, false)
    pool.render(ctx, { shadowOfWarEnabled: true, visibilityMap: [] }, { x: 0, y: 0 }, 100, 200, 200)
    expect(ctx.fill).not.toHaveBeenCalled()
    expect(ctx.stroke).not.toHaveBeenCalled()
    expect(ctx.drawImage).not.toHaveBeenCalled()
  })
})

import { buildingPerspective } from '../../src/rendering/buildingPerspective.js'
import { expect, it, vi } from 'vitest'

const audioSpy = vi.hoisted(() => ({ play: vi.fn().mockResolvedValue({ id: 'preview' }), stop: vi.fn() }))
vi.mock('../../src/sound.js', async importOriginal => ({
  ...await importOriginal(), playFixedPositionalSound: audioSpy.play, stopFixedSound: audioSpy.stop
}))
import { setGraphicsTunerOptions, TILE_SIZE } from '../../src/config.js'
import { drawCivilianLaunch, drawCivilianLaunchForeground, installCivilianLaunchTest, isCivilianLaunchArtworkVisible, registerCivilianLaunchPlayback, tickCivilianLaunchPlayback } from '../../src/rendering/civilianLaunch.js'

const base = Object.freeze({ owner: 'player1', type: 'rocketLaunchBase', health: 650, x: 5, y: 15 })
const other = Object.freeze({ ...base, owner: 'player2' })
const smokeSetting = smoke => setGraphicsTunerOptions({ smoke }, { persist: false, notify: false })
const sceneScale = buildingPerspective.rocketLaunchBase.width
const baseY = base.y * TILE_SIZE

function setup() {
  const state = { humanPlayer: base.owner, buildings: [other, base], simulationTime: 5000, scrollOffset: { x: 0, y: 160 } }
  installCivilianLaunchTest(state)
  const panel = document.body.lastElementChild
  const ctx = document.createElement('canvas').getContext('2d')
  const draws = []
  vi.spyOn(ctx, 'drawImage').mockImplementation((layer, x, y) => draws.push({ w: layer.width, h: layer.height, x, y, alpha: ctx.globalAlpha }))
  const translate = vi.spyOn(ctx, 'translate')
  const rotate = vi.spyOn(ctx, 'rotate')
  const buttons = Object.fromEntries([...panel.querySelectorAll('button')].map(button => [button.textContent, button]))
  const frame = seconds => {
    state.simulationTime = 5000 + seconds * 1000
    draws.length = 0
    translate.mockClear()
    rotate.mockClear()
    expect(drawCivilianLaunch(ctx, base, state, base.x * TILE_SIZE, baseY - state.scrollOffset.y)).toBe(true)
    return { draws: [...draws], translate: [...translate.mock.calls], rotate: [...rotate.mock.calls] }
  }
  const clean = async() => {
    await buttons.Stop.onclick()
    panel.remove()
    smokeSetting(true)
  }
  return { state, buttons, ctx, frame, clean }
}

const lowerLayer = frame => frame.draws.find(({ w, h }) => w / h > 0.30 && w / h < 0.41)
const greySmokeLayers = frame => frame.draws.filter(({ w, h }) => w / h > 1.5 && w / h < 1.75)

it('[U10097] replays the owned map sprite by simulation time with separate catches and restores idle', async() => {
  const { state, buttons, ctx, frame, clean } = setup()
  try {
    await buttons.Replay.onclick()
    expect(drawCivilianLaunch(ctx, other, state, 0, 0)).toBe(false)
    const launch = frame(3.4)
    expect(frame(3.4)).toEqual(launch)
    const booster = frame(27)
    expect(frame(100)).toEqual(booster)
    // After the last landing-dust puff dissipates the docked ship adds only
    // its upper sprite to the idle pad scene.
    const ship = frame(217)
    expect(ship.draws.length).toBe(booster.draws.length + 1)
    expect(ship).not.toEqual(launch)
    state.simulationTime = 224000
    expect(drawCivilianLaunch(ctx, base, state, 10, 20)).toBe(false)
    await buttons.Replay.onclick()
    // The restarted preview starts at the same camera and has the same art.
    expect(frame(222.4)).toEqual(launch)
    await buttons.Stop.onclick()
    expect(drawCivilianLaunch(ctx, base, state, 10, 20)).toBe(false)
  } finally {
    await clean()
  }
})

it('[U13110] launch art grows and tilts on ascent, reaches the captured world boundary and does not chase camera scrolling', async() => {
  const { state, buttons, frame, clean } = setup()
  try {
    await buttons.Launch.onclick()
    const dock = frame(1.0)
    const high = frame(10.8)
    expect(lowerLayer(high).h).toBeGreaterThan(lowerLayer(dock).h * 1.35)
    expect(high.rotate[1][0]).toBeGreaterThan(0.1)
    const nearEdge = frame(11.9)
    // The translated stack anchor is in world-local coordinates; the first
    // transform is the separate camera projection of the base.
    const worldAnchor = nearEdge.translate[0][1] + state.scrollOffset.y + nearEdge.translate[2][1]
    expect(worldAnchor).toBeLessThan(160)
    expect(lowerLayer(nearEdge).alpha).toBeLessThan(0.5)
    state.scrollOffset.y = 0
    expect(isCivilianLaunchArtworkVisible(base, state, state.scrollOffset, 500, 300)).toBe(true)
    expect(isCivilianLaunchArtworkVisible(other, state, state.scrollOffset, 500, 300)).toBe(false)
    const panned = frame(11.9)
    expect(panned.translate[0][1] - nearEdge.translate[0][1]).toBeCloseTo(160, 10)
    expect(panned.translate[2]).toEqual(nearEdge.translate[2])
    expect(lowerLayer(panned).alpha).toEqual(lowerLayer(nearEdge).alpha)
    expect(lowerLayer(frame(12.5))).toBeUndefined()
  } finally {
    await clean()
  }
})

it('[U13111] both incoming stages start at the phase camera edge and approach the unchanged tower size', async() => {
  const { state, buttons, frame, clean } = setup()
  try {
    await buttons.Replay.onclick()
    state.scrollOffset.y = 100
    const initialBooster = frame(14)
    expect(lowerLayer(initialBooster)).toBeUndefined()
    const arrivingBooster = frame(16)
    expect(lowerLayer(arrivingBooster).h).toBeGreaterThan(40 * sceneScale * 1.35)
    state.scrollOffset.y = 0
    expect(frame(16).translate[2]).toEqual(arrivingBooster.translate[2])
    expect(lowerLayer(frame(27)).h).toBe(Math.round(40 * sceneScale))
    state.scrollOffset.y = 200
    const initialShip = frame(200)
    expect(initialShip.draws.some(({ w, h }) => w < 28 * sceneScale && w / h > 0.37 && w / h < 0.43 && h > 42 * sceneScale)).toBe(false)
    const arrivingShip = frame(202)
    expect(arrivingShip.draws.some(({ w, h }) => w < 28 * sceneScale && w / h > 0.37 && w / h < 0.43 && h >= 53 * sceneScale)).toBe(true)
    expect(arrivingShip.rotate[1][0]).toBeLessThan(-0.1)
    expect(frame(216).draws.some(({ w, h }) => w === Math.round(16 * sceneScale) && h === Math.round(40.5 * sceneScale))).toBe(true)
  } finally {
    await clean()
  }
})

it('[U13112] graphics smoke toggle removes dynamic clouds while preserving the flight and bright plume', async() => {
  const { buttons, frame, clean } = setup()
  try {
    await buttons.Replay.onclick()
    smokeSetting(true)
    const first = frame(2.8)
    const second = frame(3.2)
    expect(greySmokeLayers(first).length).toBeGreaterThanOrEqual(6)
    expect(greySmokeLayers(first)).not.toEqual(greySmokeLayers(second))
    smokeSetting(false)
    const disabled = frame(2.8)
    expect(greySmokeLayers(disabled)).toHaveLength(0)
    expect(lowerLayer(disabled)).toEqual(lowerLayer(first))
    // Bright plume remains part of the authored launch art; it is prepared
    // longer and broader than the original 14x25 sprite crop.
    expect(disabled.draws.some(({ w, h }) => w === Math.round(14 * 1.3 * sceneScale) && h === Math.round(40 * sceneScale))).toBe(true)
    smokeSetting(true)
    expect(greySmokeLayers(frame(2.8))).toEqual(greySmokeLayers(first))
  } finally {
    await clean()
  }
})

it('[U13123] actual visual phase draws call audio once for launch and each catch and release on Stop', async() => {
  const { buttons, frame, clean } = setup()
  audioSpy.play.mockClear()
  audioSpy.stop.mockClear()
  try {
    await buttons.Replay.onclick()
    frame(0.5)
    frame(1.5)
    frame(3.4)
    await Promise.resolve()
    frame(16)
    frame(22)
    await Promise.resolve()
    frame(180)
    frame(205)
    frame(210)
    await Promise.resolve()
    expect(audioSpy.play.mock.calls.map(call => call[0])).toEqual(['civilianLaunch', 'civilianLanding', 'civilianLanding'])
    await buttons.Stop.onclick()
    expect(audioSpy.stop).toHaveBeenCalledTimes(3)
  } finally { await clean() }
})

it('[U13126] automatically plays separate eligible owned payload completion events without a manual test panel', async() => {
  const owned = { ...base, id: 'own-launch-base' }
  const state = { gameStarted: true, humanPlayer: 'player1', currentSessionId: 'auto-session',
    mapGrid: [], buildings: [owned], simulationTime: 5000, scrollOffset: { x: 0, y: 160 } }
  let emit
  registerCivilianLaunchPlayback(state, listener => { emit = listener; return () => {} })
  const ctx = document.createElement('canvas').getContext('2d')
  const event = { kind: 'civilian-orbital-payload-completed', owner: 'player1', launchBase: { id: owned.id } }
  const draw = () => drawCivilianLaunch(ctx, owned, state, owned.x * TILE_SIZE, owned.y * TILE_SIZE - 160)
  try {
    emit({ ...event, owner: 'player2' })
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    expect(draw()).toBe(false)
    emit(event)
    emit(event) // second separate completed payload on the same tower
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    await vi.waitFor(() => expect(draw()).toBe(true))
    state.simulationTime += 219000
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    await vi.waitFor(() => expect(draw()).toBe(true))
    state.currentSessionId = 'different-session'
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    expect(draw()).toBe(false)
  } finally { registerCivilianLaunchPlayback(null) }
})

it('[U14014] clears the active and queued guest launch artwork on disconnect and accepts only a new connected event', async() => {
  const owned = { ...base, id: 'guest-launch-base' }
  const state = { gameStarted: true, humanPlayer: 'player1', gameInstanceId: 'guest-instance', currentSessionId: 'guest-session',
    mapGrid: [], buildings: [owned], simulationTime: 5000, scrollOffset: { x: 0, y: 160 },
    multiplayerSession: { localRole: 'client', isRemote: true, status: 'connected', connectedAt: 10 },
    remoteOrbitalPurchaseView: { instance: 'guest-instance', view: { owner: 'player1' } } }
  let emit
  registerCivilianLaunchPlayback(state, listener => { emit = listener; return () => {} })
  const ctx = document.createElement('canvas').getContext('2d')
  const event = { kind: 'civilian-orbital-payload-completed', owner: 'player1', launchBase: { id: owned.id } }
  const draw = () => drawCivilianLaunch(ctx, owned, state, owned.x * TILE_SIZE, owned.y * TILE_SIZE - 160)
  try {
    emit(event); emit(event)
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    await vi.waitFor(() => expect(draw()).toBe(true))
    state.multiplayerSession.status = 'disconnected'
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    expect(draw()).toBe(false)
    emit(event)
    state.multiplayerSession = { ...state.multiplayerSession, status: 'connected', connectedAt: 20 }
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    expect(draw()).toBe(false)
    emit(event)
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    await vi.waitFor(() => expect(draw()).toBe(true))
    state.simulationTime += 219000
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    expect(draw()).toBe(false)
  } finally { registerCivilianLaunchPlayback(null) }
})

it('[U13155] climb and both arrivals run at half speed with visible acceleration and braking', async() => {
  const { buttons, frame, clean } = setup()
  try {
    await buttons.Replay.onclick()
    // Fraction of the authored height covered above the dock. The captured
    // boundary is 14 scene pixels above the original viewport.
    const progress = f => {
      const dockY = f >= 200 ? 33 : 69
      const transforms = frame(f).translate
      const dock = dockY * sceneScale
      return (dock - transforms[2][1]) / (dock + transforms[0][1] + 14 * sceneScale)
    }
    // The 10 s climb is only a quarter high at its midpoint and more than
    // three quarters high near the end: a visibly accelerating lift-off.
    expect(progress(7)).toBeCloseTo(0.25, 2)
    expect(progress(11)).toBeGreaterThan(0.75)
    // At the original 5 s climb length the stack is now still near the pad.
    expect(lowerLayer(frame(7)).h).toBeGreaterThan(40)
    // The booster misses its original 16 s catch, crosses most of the
    // remaining height in the first half of the 12 s descent, then brakes.
    expect(lowerLayer(frame(16)).h).toBeGreaterThan(50)
    expect(1 - progress(21)).toBeGreaterThan(0.7)
    expect(progress(26)).toBeLessThan(0.02)
    // The ship arrival brakes the same way before its 213 s catch.
    expect(1 - progress(208.5)).toBeGreaterThan(0.7)
    expect(progress(212)).toBeLessThan(0.02)
  } finally { await clean() }
})

// The two passes deliberately bracket ordinary asset draws. A foreground
// pass without a matching base pass never redraws stale art.
it('[U13154] paints the moving artwork and front arm in a separate single-use foreground pass', async() => {
  const { ctx, state, buttons, clean } = setup()
  try {
    await buttons.Launch.onclick()
    state.simulationTime += 3500
    const draw = vi.mocked(ctx.drawImage)
    draw.mockClear()
    expect(drawCivilianLaunch(ctx, base, state, 10, 20, 'base')).toBe(true)
    expect(draw.mock.calls.some(([layer]) => layer.width === Math.round(31 * sceneScale) && layer.height === Math.round(15 * sceneScale))).toBe(false)
    const previous = draw.mock.calls.length
    expect(drawCivilianLaunchForeground(ctx, state)).toBe(true)
    const foreground = draw.mock.calls.slice(previous).map(([layer]) => [layer.width, layer.height])
    expect(foreground.some(([w, h]) => w >= Math.round(14 * sceneScale) && w <= 24 * sceneScale && h >= Math.round(40 * sceneScale))).toBe(true)
    expect(foreground.at(-1)).toEqual([Math.round(31 * sceneScale), Math.round(15 * sceneScale)])
    expect(drawCivilianLaunchForeground(ctx, state)).toBe(false)
    await buttons.Stop.onclick()
    expect(drawCivilianLaunchForeground(ctx, state)).toBe(false)
  } finally { await clean() }
})

// The extra visual length must extend upward from the same joint/landing anchor.
it('[U15257] keeps the extended upper stage joined to the original booster and catch anchor', async() => {
  const { buttons, frame, clean } = setup()
  try {
    await buttons.Replay.onclick()
    const launch = frame(1)
    const lower = launch.draws.find(({ w, h }) => w === Math.round(14 * sceneScale) && h === Math.round(40 * sceneScale))
    const upper = launch.draws.find(({ w, h }) => w === Math.round(16 * sceneScale) && h === Math.round(40.5 * sceneScale))
    expect(lower).toBeDefined()
    expect(upper).toBeDefined()
    expect(upper.y + upper.h).toBe(lower.y + Math.round(4 * sceneScale))
    const caught = frame(216).draws.find(({ w, h }) => w === upper.w && h === upper.h)
    expect(caught.y + caught.h).toBe(0)
  } finally { await clean() }
})

it('[U15258] resumes an interrupted automatic presentation without losing its original clock', async() => {
  const owned = { ...base, id: 'own-interrupt-base' }
  const state = { gameStarted: true, humanPlayer: 'player1', currentSessionId: 'auto-session', mapGrid: [], buildings: [owned], simulationTime: 5000, scrollOffset: { x: 0, y: 160 } }
  let emit
  registerCivilianLaunchPlayback(state, listener => { emit = listener; return () => {} })
  const ctx = document.createElement('canvas').getContext('2d')
  const draw = () => drawCivilianLaunch(ctx, owned, state, owned.x * TILE_SIZE, owned.y * TILE_SIZE - 160)
  installCivilianLaunchTest(state)
  const panel = document.body.lastElementChild
  try {
    emit({ kind: 'civilian-orbital-payload-completed', owner: 'player1', launchBase: { id: owned.id }, simulationTime: 5000 })
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    await vi.waitFor(() => expect(draw()).toBe(true))
    state.simulationTime += 5000
    await [...panel.querySelectorAll('button')].find(button => button.textContent === 'Stop').onclick()
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    await vi.waitFor(() => expect(draw()).toBe(true))
    state.simulationTime = 223000
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    expect(draw()).toBe(false)
  } finally { panel.remove(); registerCivilianLaunchPlayback(null) }
})

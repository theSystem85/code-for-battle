import { expect, it, vi } from 'vitest'

const audioSpy = vi.hoisted(() => ({ play: vi.fn().mockResolvedValue({ id: 'preview' }), stop: vi.fn() }))
vi.mock('../../src/sound.js', async importOriginal => ({
  ...await importOriginal(), playFixedPositionalSound: audioSpy.play, stopFixedSound: audioSpy.stop
}))
import { setGraphicsTunerOptions, TILE_SIZE } from '../../src/config.js'
import { drawCivilianLaunch, installCivilianLaunchTest, isCivilianLaunchArtworkVisible, registerCivilianLaunchPlayback, tickCivilianLaunchPlayback } from '../../src/rendering/civilianLaunch.js'

const base = Object.freeze({ owner: 'player1', type: 'rocketLaunchBase', health: 650, x: 5, y: 15 })
const other = Object.freeze({ ...base, owner: 'player2' })
const smokeSetting = smoke => setGraphicsTunerOptions({ smoke }, { persist: false, notify: false })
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
    const booster = frame(16)
    expect(frame(180)).toEqual(booster)
    const ship = frame(200)
    expect(ship.draws.length).toBe(booster.draws.length + 1)
    expect(ship).not.toEqual(launch)
    state.simulationTime = 206000
    expect(drawCivilianLaunch(ctx, base, state, 10, 20)).toBe(false)
    await buttons.Replay.onclick()
    // The restarted preview starts at the same camera and has the same art.
    expect(frame(204.4)).toEqual(launch)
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
    const high = frame(5.5)
    expect(lowerLayer(high).h).toBeGreaterThan(lowerLayer(dock).h * 1.35)
    expect(high.rotate[1][0]).toBeGreaterThan(0.1)
    const nearEdge = frame(6.6)
    // The translated stack anchor is in world-local coordinates; the first
    // transform is the separate camera projection of the base.
    const worldAnchor = baseY + nearEdge.translate[2][1]
    expect(worldAnchor).toBeLessThan(160)
    expect(lowerLayer(nearEdge).alpha).toBeLessThan(0.5)
    state.scrollOffset.y = 0
    expect(isCivilianLaunchArtworkVisible(base, state, state.scrollOffset, 500, 300)).toBe(true)
    expect(isCivilianLaunchArtworkVisible(other, state, state.scrollOffset, 500, 300)).toBe(false)
    const panned = frame(6.6)
    expect(panned.translate[0][1] - nearEdge.translate[0][1]).toBe(160)
    expect(panned.translate[2]).toEqual(nearEdge.translate[2])
    expect(lowerLayer(panned).alpha).toEqual(lowerLayer(nearEdge).alpha)
    expect(lowerLayer(frame(8.8))).toBeUndefined()
  } finally {
    await clean()
  }
})

it('[U13111] both incoming stages start at the phase camera edge and approach the unchanged tower size', async() => {
  const { state, buttons, frame, clean } = setup()
  try {
    await buttons.Replay.onclick()
    state.scrollOffset.y = 100
    const initialBooster = frame(10)
    expect(lowerLayer(initialBooster)).toBeUndefined()
    const arrivingBooster = frame(11.5)
    expect(lowerLayer(arrivingBooster).h).toBeGreaterThan(40 * 1.35)
    state.scrollOffset.y = 0
    expect(frame(11.5).translate[2]).toEqual(arrivingBooster.translate[2])
    expect(lowerLayer(frame(16)).h).toBe(40)
    state.scrollOffset.y = 200
    const initialShip = frame(189)
    expect(initialShip.draws.some(({ w, h }) => w < 28 && w / h > 0.54 && w / h < 0.65 && h > 28)).toBe(false)
    const arrivingShip = frame(191.5)
    expect(arrivingShip.draws.some(({ w, h }) => w < 28 && w / h > 0.54 && w / h < 0.65 && h >= 35)).toBe(true)
    expect(arrivingShip.rotate[1][0]).toBeLessThan(-0.1)
    expect(frame(200).draws.some(({ w, h }) => w === 16 && h === 27)).toBe(true)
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
    // Bright plume remains part of the authored launch art.
    expect(disabled.draws.some(({ w, h }) => w === 14 && h === 25)).toBe(true)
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
    frame(10)
    frame(12)
    await Promise.resolve()
    frame(180)
    frame(189)
    frame(192)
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
    state.simulationTime += 202000
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    await vi.waitFor(() => expect(draw()).toBe(true))
    state.currentSessionId = 'different-session'
    tickCivilianLaunchPlayback(state, state.scrollOffset)
    expect(draw()).toBe(false)
  } finally { registerCivilianLaunchPlayback(null) }
})

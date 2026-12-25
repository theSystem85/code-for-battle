import { expect, it, vi } from 'vitest'
import { drawCivilianLaunch, installCivilianLaunchTest } from '../../src/rendering/civilianLaunch.js'

it('[U10097] replays the owned map sprite by simulation time with separate catches and restores idle', async() => {
  const base = Object.freeze({ owner: 'player1', type: 'rocketLaunchBase', health: 650 })
  const other = Object.freeze({ ...base, owner: 'player2' })
  const state = { humanPlayer: base.owner, buildings: [other, base], simulationTime: 5000 }
  installCivilianLaunchTest(state)
  const panel = document.body.lastElementChild
  const replay = panel.querySelector('button')
  const ctx = document.createElement('canvas').getContext('2d')
  const draw = vi.spyOn(ctx, 'drawImage')
  const frame = seconds => {
    state.simulationTime = 5000 + seconds * 1000
    draw.mockClear()
    expect(drawCivilianLaunch(ctx, base, state, 10, 20)).toBe(true)
    return draw.mock.calls.map(([layer, x, y]) => [layer.width, layer.height, x, y])
  }
  try {
    await replay.onclick()
    expect(drawCivilianLaunch(ctx, other, state, 0, 0)).toBe(false)
    const launch = frame(3.4)
    expect(frame(3.4)).toEqual(launch)
    const booster = frame(16)
    expect(frame(180)).toEqual(booster)
    const ship = frame(196)
    expect(ship.length).toBe(booster.length + 1)
    expect(ship).not.toEqual(launch)
    state.simulationTime = 206000
    expect(drawCivilianLaunch(ctx, base, state, 10, 20)).toBe(false)
    await replay.onclick()
    expect(frame(204.4)).toEqual(launch)
    await panel.lastElementChild.onclick()
    expect(drawCivilianLaunch(ctx, base, state, 10, 20)).toBe(false)
  } finally {
    panel.remove()
  }
})

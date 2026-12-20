import { describe, it, expect, vi } from 'vitest'
vi.mock('../../src/input/remoteControlState.js', () => ({ clearRemoteControlSource: vi.fn(), syncRemoteControlAction: vi.fn() }))
import { bindGyroActions, angleDelta, gyroIntensity, gyroSettings } from '../../src/input/gyro.js'
import { clearRemoteControlSource, syncRemoteControlAction } from '../../src/input/remoteControlState.js'
bindGyroActions(clearRemoteControlSource, syncRemoteControlAction)
describe('Gyro input', () => {
  it('[U07467] wraps yaw across north without a full turn', () => {
    expect(angleDelta(1, 359)).toBe(2)
    expect(angleDelta(359, 1)).toBe(-2)
  })
  it('[U07468] keeps neutral stable and limits full tilt', () => {
    expect(gyroIntensity(2)).toBe(0)
    expect(gyroIntensity(30)).toBe(1)
    expect(gyroIntensity(-60)).toBe(-1)
  })
  it('[U07469] defaults visual effects and gyro availability on', () => {
    expect(gyroSettings.air).toBe(true)
    expect(gyroSettings.smoke).toBe(true)
    expect(gyroSettings.enabled).toBe(true)
  })
})

describe('Gyro device controls', () => {
  it('[U07470] calibrates neutral, applies mapped rotation and releases on exit', async() => {
    const { handleOrientation, toggleGyro, setGyroEngaged } = await import('../../src/input/gyro.js')
    const { syncRemoteControlAction, clearRemoteControlSource } = await import('../../src/input/remoteControlState.js')
    const { gameState } = await import('../../src/gameState.js')
    gameState.gamePaused = false
    window.DeviceOrientationEvent = class {}
    setGyroEngaged(true)
    handleOrientation({ alpha: 359, beta: 40, gamma: 0 })
    await toggleGyro()
    handleOrientation({ alpha: 1, beta: 10, gamma: 30 })
    expect(syncRemoteControlAction).toHaveBeenCalledWith('forward', 'gyro', true, 1)
    expect(syncRemoteControlAction).toHaveBeenCalledWith('turnRight', 'gyro', true, 1)
    setGyroEngaged(false)
    expect(clearRemoteControlSource).toHaveBeenCalledWith('gyro')
  })
  it('[U07471] maps inverted yaw to steering and suppresses input while paused', async() => {
    const { handleOrientation, setGyroEngaged } = await import('../../src/input/gyro.js')
    const { syncRemoteControlAction, clearRemoteControlSource } = await import('../../src/input/remoteControlState.js')
    const { gameState } = await import('../../src/gameState.js')
    gyroSettings.yaw = 'turn'
    gyroSettings.yawInvert = true
    gameState.gamePaused = false
    setGyroEngaged(true)
    handleOrientation({ alpha: 1, beta: 10, gamma: 30 })
    handleOrientation({ alpha: 31, beta: 10, gamma: 30 })
    expect(syncRemoteControlAction).toHaveBeenCalledWith('turnLeft', 'gyro', true, 1)
    gameState.gamePaused = true
    clearRemoteControlSource.mockClear()
    handleOrientation({ alpha: 61, beta: 10, gamma: 30 })
    expect(clearRemoteControlSource).toHaveBeenCalledWith('gyro')
    gyroSettings.yaw = 'aim'
    gyroSettings.yawInvert = false
    setGyroEngaged(false)
  })

})

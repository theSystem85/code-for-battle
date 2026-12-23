import { describe, expect, it, vi } from 'vitest'
import { renderResumableLobbyPanel } from '../../src/ui/resumableLobbyPanel.js'

const waiting = { state: 'waiting', hostReady: true, seats: [{ partyId: 'player2', ready: false, released: false }, { partyId: 'player3', ready: true, released: false }] }

describe('saved multiplayer waiting UI', () => {
  it('[U09617] cannot start before every expected seat is ready; requires deliberate release', async() => {
    const container = document.createElement('div')
    document.body.append(container)
    const coordinator = { startHost: vi.fn(), releaseHostSeat: vi.fn().mockResolvedValue(waiting) }
    const confirmRelease = vi.fn(() => false)
    renderResumableLobbyPanel(container, { status: waiting, coordinator, confirmRelease })
    const buttons = [...container.querySelectorAll('button')]
    expect(buttons.find(button => button.textContent === 'Start together').disabled).toBe(true)
    buttons.find(button => button.textContent === 'Release seat').click()
    expect(coordinator.releaseHostSeat).not.toHaveBeenCalled()
    confirmRelease.mockReturnValue(true)
    await Promise.resolve()
    await Promise.resolve()
    buttons.find(button => button.textContent === 'Release seat').click()
    expect(coordinator.releaseHostSeat).toHaveBeenCalledWith('player2', true)
    container.remove()
  })

  it('[U09618] enables synchronized start only when the host and all unreleased seats are ready', () => {
    const container = document.createElement('div')
    const coordinator = { startHost: vi.fn().mockResolvedValue({ state: 'running' }), releaseHostSeat: vi.fn() }
    const ready = { ...waiting, seats: waiting.seats.map(seat => ({ ...seat, ready: true })) }
    renderResumableLobbyPanel(container, { status: ready, coordinator })
    const button = [...container.querySelectorAll('button')].find(item => item.textContent === 'Start together')
    expect(button.disabled).toBe(false)
    button.click()
    expect(coordinator.startHost).toHaveBeenCalledOnce()
    renderResumableLobbyPanel(container, { status: { ...ready, hostReady: false }, coordinator })
    expect([...container.querySelectorAll('button')].find(item => item.textContent === 'Start together').disabled).toBe(true)
  })
})

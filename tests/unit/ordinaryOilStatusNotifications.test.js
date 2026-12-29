import { expect, it, vi } from 'vitest'
vi.mock('../../src/ui/notifications.js', () => ({ showNotification: vi.fn() }))
vi.mock('../../src/ui/tutorialSystem/helpers.js', () => ({ focusCameraOnUnit: vi.fn() }))
// FEAT-beb962fd14f443d5bfc78eb710d7019d: the voice layer is mocked so the
// wiring tests assert call counts only, never real speech.
const speakOrdinaryStatusNotice = vi.hoisted(() => vi.fn(() => true))
vi.mock('../../src/audio/ordinaryStatusVoice.js', () => ({ speakOrdinaryStatusNotice }))
import { showNotification } from '../../src/ui/notifications.js'
import { createOrdinaryOilStatusTracker, resolveOrdinaryOilNoticeUnit, startOrdinaryOilStatusNotifications } from '../../src/ui/ordinaryOilStatusNotifications.js'

function fixture() {
  const unit = { id: 'resource', type: 'harvester', owner: 'player1', health: 100, x: 100, y: 120, oilLeakActive: false }
  const state = { gameStarted: true, gameInstanceId: 'match', humanPlayer: 'player1', units: [unit] }
  return { unit, state, tracker: createOrdinaryOilStatusTracker() }
}

it('[U10040] reports a single ordinary owned status transition, then rearms only on clear', () => {
  const { unit, state, tracker } = fixture()
  expect(tracker.sample(state)).toEqual([])
  unit.oilLeakActive = true
  expect(tracker.sample(state)).toEqual([{ instance: 'match', owner: 'player1', id: 'resource', type: 'harvester', label: 'Harvester', token: expect.any(Object) }])
  expect(tracker.sample(state)).toEqual([])
  unit.oilLeakActive = false
  expect(tracker.sample(state)).toEqual([])
  unit.oilLeakActive = true
  expect(tracker.sample(state)).toHaveLength(1)
})

it('[U10041] does not inspect status on unrelated or non-owned entities', () => {
  const { state, tracker } = fixture()
  const forbidden = { id: 'other', owner: 'player2', type: 'harvester', health: 100, get oilLeakActive() { throw new Error('not owner') } }
  const unrelated = { id: 'unrelated', owner: 'player1', type: 'other', health: 100, get oilLeakActive() { throw new Error('not an ordinary service unit') } }
  state.units.push(forbidden, unrelated)
  expect(tracker.sample(state)).toEqual([])
  expect(tracker.sample(state)).toEqual([])
})

it('[U10042] initial active imports, replacement identity, map reset and match changes establish a baseline', () => {
  const { unit, state, tracker } = fixture()
  unit.oilLeakActive = true
  expect(tracker.sample(state)).toEqual([])
  unit.oilLeakActive = false
  tracker.sample(state)
  state.units = [{ ...unit, oilLeakActive: true }]
  expect(tracker.sample(state)).toEqual([])
  tracker.reset()
  expect(tracker.sample(state)).toEqual([])
  state.gameInstanceId = 'next'
  expect(tracker.sample(state)).toEqual([])
})

it('[U10043] disables observation and click-through in replay, remote, spectator or terminal scope', () => {
  const { unit, state, tracker } = fixture()
  tracker.sample(state)
  unit.oilLeakActive = true
  const [notice] = tracker.sample(state)
  expect(resolveOrdinaryOilNoticeUnit(state, notice)).toBe(unit)
  for (const change of [{ replayMode: true }, { replay: { recordingActive: true } }, { mapEditMode: true }, { isSpectator: true }, { gameOver: true }, { multiplayerSession: { localRole: 'guest', status: 'connected', isRemote: true } }]) {
    const inactive = { ...state, ...change }
    expect(tracker.sample(inactive)).toEqual([])
    expect(resolveOrdinaryOilNoticeUnit(inactive, notice)).toBeNull()
  }
})

it('[U10044] stale unit references cannot focus a replacement other owner or new match', () => {
  const { unit, state, tracker } = fixture()
  tracker.sample(state)
  unit.oilLeakActive = true
  const [notice] = tracker.sample(state)
  expect(resolveOrdinaryOilNoticeUnit({ ...state, gameInstanceId: 'next' }, notice)).toBeNull()
  expect(resolveOrdinaryOilNoticeUnit({ ...state, units: [{ ...unit }] }, notice)).toBeNull()
  unit.owner = 'player2'
  expect(resolveOrdinaryOilNoticeUnit(state, notice)).toBeNull()
  unit.owner = 'player1'
  unit.health = 0
  expect(resolveOrdinaryOilNoticeUnit(state, notice)).toBeNull()
})

it('[U11276] the voice layer reads each observed transition exactly once and rearms like the text notice', () => {
  vi.useFakeTimers()
  showNotification.mockClear()
  speakOrdinaryStatusNotice.mockClear()
  const { unit, state } = fixture()
  window.gameState = state
  const stop = startOrdinaryOilStatusNotifications()
  try {
    vi.advanceTimersByTime(750)
    expect(showNotification).not.toHaveBeenCalled()
    expect(speakOrdinaryStatusNotice).not.toHaveBeenCalled()
    unit.oilLeakActive = true
    vi.advanceTimersByTime(750)
    expect(showNotification).toHaveBeenCalledTimes(1)
    expect(showNotification.mock.calls[0][0]).toBe('I’m leaking oil!')
    expect(showNotification.mock.calls[0][2].historyMessage).toBe('Harvester: I’m leaking oil!')
    expect(speakOrdinaryStatusNotice).toHaveBeenCalledTimes(1)
    expect(speakOrdinaryStatusNotice).toHaveBeenCalledWith('I’m leaking oil!')
    vi.advanceTimersByTime(2250)
    expect(showNotification).toHaveBeenCalledTimes(1)
    expect(speakOrdinaryStatusNotice).toHaveBeenCalledTimes(1)
    unit.oilLeakActive = false
    vi.advanceTimersByTime(750)
    unit.oilLeakActive = true
    vi.advanceTimersByTime(750)
    expect(showNotification).toHaveBeenCalledTimes(2)
    expect(speakOrdinaryStatusNotice).toHaveBeenCalledTimes(2)
  } finally {
    stop()
    vi.useRealTimers()
    delete window.gameState
  }
})

it('[U11277] the notice covers the whole ordinary service fleet including the tanker truck', () => {
  const tracker = createOrdinaryOilStatusTracker()
  const fleet = ['harvester', 'tankerTruck', 'ambulance', 'fireEngine'].map((type, index) => (
    { id: `u${index}`, type, owner: 'player1', health: 100, x: 0, y: 0, oilLeakActive: false }
  ))
  const state = { gameStarted: true, gameInstanceId: 'fleet', humanPlayer: 'player1', units: fleet }
  tracker.sample(state)
  fleet[1].oilLeakActive = true
  const alerts = tracker.sample(state)
  expect(alerts).toHaveLength(1)
  expect(alerts[0].label).toBe('Tanker Truck')
  expect(resolveOrdinaryOilNoticeUnit(state, alerts[0])).toBe(fleet[1])
})

it('[U99975] independently observes own service fire status, then rearms after it clears', () => {
  const { unit, state, tracker } = fixture()
  state.simulationTime = 100
  expect(tracker.sample(state)).toEqual([])
  unit.oilBurningUntil = 5000
  unit.oilLeakActive = true
  const notices = tracker.sample(state)
  expect(notices).toHaveLength(2)
  expect(notices[1].kind).toBe('fire')
  expect(resolveOrdinaryOilNoticeUnit(state, notices[1])).toBe(unit)
  unit.oilBurningUntil = 8000
  expect(tracker.sample(state)).toEqual([])
  state.simulationTime = 8000
  expect(tracker.sample(state)).toEqual([])
  unit.oilBurningUntil = 9000
  expect(tracker.sample(state)).toEqual([expect.objectContaining({ kind: 'fire' })])
})

it('[U99976] reads the ordinary fire notice once and does not change the game status', () => {
  vi.useFakeTimers()
  showNotification.mockClear()
  speakOrdinaryStatusNotice.mockClear()
  const { unit, state } = fixture()
  state.simulationTime = 500
  window.gameState = state
  const stop = startOrdinaryOilStatusNotifications()
  try {
    vi.advanceTimersByTime(750)
    unit.oilBurningUntil = 1000
    vi.advanceTimersByTime(750)
    expect(showNotification).toHaveBeenCalledWith('I’m on fire!', 3000, expect.objectContaining({ historyMessage: 'Harvester: I’m on fire!', onActivate: expect.any(Function) }))
    expect(speakOrdinaryStatusNotice).toHaveBeenCalledWith('I’m on fire!')
    vi.advanceTimersByTime(1500)
    expect(speakOrdinaryStatusNotice).toHaveBeenCalledTimes(1)
    expect(unit.oilBurningUntil).toBe(1000)
  } finally {
    stop()
    vi.useRealTimers()
    delete window.gameState
  }
})

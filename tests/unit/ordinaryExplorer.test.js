import { expect, it } from 'vitest'
import { reservationSnapshot, workflows } from '../../src/ui/policies/ordinaryWorkflows.js'

const host = { humanPlayer: 'player1', multiplayerSession: { localRole: 'host', status: 'idle' } }
const plan = (owner, timedOut = false) => Object.freeze({
  type: 'hospital', reservation: Object.freeze({ owner, version: 1, blockedSince: 45, timedOut })
})

it('[U98261] counts only recognized own metadata without inferring placement from a timestamp', () => {
  const blueprints = Object.freeze([plan('player1'), plan('player1', true), plan('player2', true),
    plan(null), { type: 'hospital' }, { ...plan('player1'), type: 'unknown' }])
  expect(reservationSnapshot(Object.freeze({ ...host, blueprints }))).toEqual({ total: 2, timedOut: 1 })
})

it('[U98262] withholds observations before reading plans in nonlocal, guest and replay contexts', () => {
  for (const context of [{ replayMode: true }, { replay: { recordingActive: true } },
    { multiplayerSession: { localRole: 'host', status: 'connected' } },
    { multiplayerSession: { localRole: 'client', status: 'idle' } }, { humanPlayer: null }]) {
    expect(reservationSnapshot({ ...host, ...context, get blueprints() { throw Error('private') } })).toBeNull()
  }
})

it('[U98263] resolves every drill-down to an immediate child and keeps missing mappings edge-free', () => {
  for (const view of Object.values(workflows)) {
    if (view.gap) expect(view.edges).toBeUndefined()
    for (const child of view.children || []) expect(workflows[child]).toBeDefined()
    for (const [, , , child] of view.edges || []) if (child) expect(view.children).toContain(child)
  }
})

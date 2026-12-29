import { beforeEach, expect, it } from 'vitest'
import { captureModelUsage, currentModelUsageStatistics, normalizeModelUsage, recentModelUsageStatistics, resetModelUsageStatistics } from '../../src/ai/modelUsageStatistics.js'

beforeEach(() => localStorage.clear())
const state = () => ({ gameStarted: true, gameInstanceId: 'm1', humanPlayer: 'player1' })

it('[U99977] normalizes only exact finite engine counts, including classifier zero output', () => {
  expect(normalizeModelUsage({ prompt_tokens:74, generated_tokens:0 })).toEqual({ inputTokens:74, outputTokens:0 })
  expect(normalizeModelUsage({ inputTokens:3, outputTokens:5 })).toEqual({ inputTokens:3, outputTokens:5 })
  expect(normalizeModelUsage({ prompt_tokens:2 })).toBeNull()
  expect(normalizeModelUsage({ prompt_tokens:-1, completion_tokens:0 })).toBeNull()
  expect(normalizeModelUsage({ prompt_tokens:'2', completion_tokens:0 })).toBeNull()
})
it('[U99978] separates four owners and counts each receipt once, never serializing text', () => {
  const s = state()
  const records = [1,2,3,4].map(n => captureModelUsage(s, `player${n}`))
  records.forEach((record,n) => record({ prompt_tokens:n + 1, completion_tokens:n, text:'secret text' }))
  records[0]({ prompt_tokens:100, completion_tokens:100 })
  captureModelUsage(s,'player2')(null)
  const { byPlayer } = currentModelUsageStatistics(s)
  expect(Object.keys(byPlayer)).toHaveLength(4)
  expect(byPlayer.player1).toEqual({ inputTokens:1,outputTokens:0,measuredRequests:1,unknownRequests:0 })
  expect(byPlayer.player2).toEqual({ inputTokens:2,outputTokens:1,measuredRequests:1,unknownRequests:1 })
  expect(JSON.stringify(recentModelUsageStatistics())).not.toContain('secret text')
})
it('[U99979] reset and changed match isolate data and suppress stale responses', () => {
  const s = state()
  captureModelUsage(s,'player1')({ prompt_tokens:5,completion_tokens:2 })
  const stale = captureModelUsage(s,'player1')
  resetModelUsageStatistics(s)
  stale({ prompt_tokens:100,completion_tokens:100 })
  expect(currentModelUsageStatistics(s)).toBeNull()
  captureModelUsage(s,'player1')({ prompt_tokens:7,completion_tokens:3 })
  expect(recentModelUsageStatistics()).toHaveLength(2)
  const before = captureModelUsage(s,'player2')
  s.gameInstanceId = 'm2'
  before({ prompt_tokens:40,completion_tokens:40 })
  expect(currentModelUsageStatistics(s)).toBeNull()
})
it('[U99980] guest cannot write counters for other players, and no active session means no storage', () => {
  const s = { ...state(), multiplayerSession:{ localRole:'guest' } }
  captureModelUsage(s,'player2')({ prompt_tokens:2,completion_tokens:0 })
  captureModelUsage({ ...s,isSpectator:true },'player1')({ prompt_tokens:1,completion_tokens:0 })
  expect(recentModelUsageStatistics()).toHaveLength(0)
  captureModelUsage(s,'player1')({ prompt_tokens:4,completion_tokens:1 })
  expect(Object.keys(currentModelUsageStatistics(s).byPlayer)).toEqual(['player1'])
})

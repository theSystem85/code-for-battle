import { describe, expect, it, vi } from 'vitest'
import { draftProvider, mapReply, reviewIssue } from '../../src/automation/economyDraft.js'
import { abortRecognition, openRecognition } from '../../src/voice/recognition.js'

vi.mock('../../src/perks/perkState.js', () => ({ isItemUnlocked: () => true }))
vi.mock('../../src/gameState.js', () => ({ gameState: { humanPlayer: 'player1' } }))

describe('Economy review', () => {
  it('[U99700] parses fixed own harvester totals with ordinary factory delivery', () => {
    const source = mapReply('harvester 4')
    expect(source).toContain('unitCount(unitType=harvester).absolute < 4')
    expect(reviewIssue(source)).toBe('')
  })
  it('[U99701] validates both service vehicle templates', () => {
    expect(reviewIssue(mapReply('ambulance 1'))).toBe('')
    expect(reviewIssue(mapReply('tankerTruck 20'))).toBe('')
  })
  it('[U99702] refuses ambiguous, malformed and out-of-range replies', () => {
    for (const reply of [null, {}, 'ambulance 0', 'harvester 21', 'harvester 4 per refinery', 'ambulance 1\ntankerTruck 1', 'unsupported']) {
      expect(mapReply(reply)).toBeNull()
    }
  })
  it('[U99703] checks the entire edited draft including matching vehicle names', () => {
    const source = mapReply('ambulance 1')
    expect(reviewIssue(source.replace('< 1', '< 3'))).toBe('')
    expect(reviewIssue(source.replace('ambulance', 'harvester'))).toBeTruthy()
    expect(reviewIssue(source + '\n')).toBeTruthy()
    expect(reviewIssue(source.replace('quantity=1', 'quantity=2'))).toBeTruthy()
  })
  it('[U99704] requires an explicitly selected model and credential-free endpoint', () => {
    const settings = { economicModelPool: [{ provider: 'ollama', model: 'sample' }], endpoint: { provider: 'ollama', baseUrl: 'http://localhost:11434/' } }
    expect(draftProvider(settings)).toBeNull()
    settings.draftModelKey = 'ollama:sample'
    expect(draftProvider(settings)).toEqual({ model: 'sample', baseUrl: 'http://localhost:11434' })
    settings.endpoint.baseUrl += '?extra=value'
    expect(draftProvider(settings)).toBeNull()
  })
  it('[U99705] gives dictation exclusive access and detaches callbacks on abort', () => {
    class MockSpeech { abort = vi.fn() }
    const first = openRecognition(MockSpeech, true, () => abortRecognition(first))
    first.onresult = vi.fn()
    const second = openRecognition(MockSpeech, false, () => abortRecognition(second))
    expect(first.abort).toHaveBeenCalledOnce()
    expect(first.onresult).toBeNull()
    expect(second.lang).toBe('en-US')
    expect(second.continuous).toBe(false)
    abortRecognition(second)
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gameState } from '../../src/gameState.js'
import { applyPerkPurchase, canPurchasePerk, exportPerkState, getPerkLedger, getPerkStateHash, grantPerkStars, hasLivingCommandCenter, isItemUnlocked, ownsPerk, resetPerkState, restorePerkState, setAutomationPerkMode, getPolicyLock, requestPerkPurchase } from '../../src/perks/perkState.js'

vi.mock('../../src/network/commandBroadcast.js', async importOriginal => ({ ...await importOriginal(), broadcastGameCommand: vi.fn() }))

describe('perk ledger and purchases', () => {
  beforeEach(() => { resetPerkState(); gameState.buildings = [] })

  it('[U07277] tracks earned, spent and available stars without losing them on death', () => {
    const unit = { owner: 'player1' }
    grantPerkStars(unit, 2)
    grantPerkStars(unit, 3)
    expect(getPerkLedger('player1')).toMatchObject({ earned: 5, spent: 0, available: 5 })
    expect(getPerkLedger('player1').earned).toBe(5)
  })

  it('[U07278] validates a purchase and atomically grants included lane starters', () => {
    grantPerkStars({ owner: 'player1' }, 5)
    expect(canPurchasePerk('player1', 'cc.unit.start').reason).toBe('noCommandCenter')
    gameState.buildings.push({ type: 'commandCenter', owner: 'player1', health: 400 })
    expect(hasLivingCommandCenter('player1')).toBe(true)
    expect(applyPerkPurchase('player1', 'cc.unit.start', 5)).toEqual({ ok: true })
    expect(ownsPerk('player1', 'cc.unit.if.own')).toBe(true)
    expect(ownsPerk('player1', 'cc.unit.do.service')).toBe(true)
    expect(getPerkLedger('player1')).toMatchObject({ earned: 5, spent: 5, available: 0 })
    expect(canPurchasePerk('player1', 'cc.unit.start').reason).toBe('owned')
  })

  it('[U09656] connected host applies its own purchase while guest waits for host authority', async() => {
    const previous = gameState.multiplayerSession, previousOwner = gameState.humanPlayer
    const { broadcastGameCommand } = await import('../../src/network/commandBroadcast.js')
    try {
      gameState.humanPlayer = 'player1'
      gameState.multiplayerSession = { isRemote: true, localRole: 'host' }
      grantPerkStars({ owner: 'player1' }, 5)
      gameState.buildings.push({ type: 'commandCenter', owner: 'player1', health: 400 })
      expect(await requestPerkPurchase('cc.base.start')).toEqual({ ok: true })
      expect(getPerkLedger('player1')).toMatchObject({ spent: 2, owned: expect.arrayContaining(['cc.base.start']) })
      expect(broadcastGameCommand).toHaveBeenLastCalledWith('perk-purchase', expect.objectContaining({ actorId: 'player1', perkId: 'cc.base.start', expectedCost: 2 }), 'player1')
      gameState.humanPlayer = 'player2'
      gameState.multiplayerSession = { isRemote: true, localRole: 'client' }
      grantPerkStars({ owner: 'player2' }, 5)
      gameState.buildings.push({ type: 'commandCenter', owner: 'player2', health: 400 })
      expect(await requestPerkPurchase('cc.base.start')).toEqual({ ok: true })
      expect(getPerkLedger('player2')).toMatchObject({ spent: 0, owned: [] })
      expect(broadcastGameCommand).toHaveBeenLastCalledWith('perk-purchase', expect.objectContaining({ actorId: 'player2', perkId: 'cc.base.start', expectedCost: 2 }), 'player2')
    } finally { gameState.multiplayerSession = previous; gameState.humanPlayer = previousOwner }
  })

  it('[U07279] round trips deterministic state and supports the sandbox escape hatch', () => {
    setAutomationPerkMode('allUnlocked')
    expect(isItemUnlocked('player1', 'unit', 'effect', 'takeoff')).toBe(true)
    const payload = exportPerkState()
    const hash = getPerkStateHash()
    resetPerkState()
    restorePerkState(payload)
    expect(getPerkStateHash()).toBe(hash)
  })

  it('[U07414] restores production action and option access from purchased perks in older saves', () => {
    vi.stubGlobal('__AUTOMATION_PERK_MODE__', undefined)
    try {
      restorePerkState({ owners: { player: { earned: 3, spent: 3, owned: ['cc.prod.start'] } } })
      const payload = exportPerkState()
      resetPerkState()
      restorePerkState(payload)
      expect(getPerkLedger('player1').owned).toContain('cc.prod.do.ground')
      expect(isItemUnlocked('player1', 'unitBuild', 'effect', 'buildUnits')).toBe(true)
      expect(isItemUnlocked('player1', 'unitBuild', 'option', 'buildUnits', 'tank')).toBe(true)
      expect(isItemUnlocked('player1', 'unitBuild', 'option', 'buildUnits', 'attackBase')).toBe(false)

      gameState.buildings.push({ type: 'commandCenter', owner: 'player1', health: 400 })
      const policy = { variant: 'unitBuild', states: [{ effect: { type: 'buildUnits', unitType: 'tank', delivery: 'attackBase' } }] }
      expect(getPolicyLock('player1', policy)).toMatch(/Deployment Orders/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('[U07288] keeps the canonical ledger inside gameState', () => {
    grantPerkStars({ owner: 'player1' }, 4)
    expect(gameState.perks.owners.player1.earned).toBe(4)
    const payload = JSON.parse(JSON.stringify(gameState.perks))
    resetPerkState()
    restorePerkState(payload)
    expect(getPerkLedger('player1')).toMatchObject({ earned: 4, spent: 0, available: 4 })
  })
})

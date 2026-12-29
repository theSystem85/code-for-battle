import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PERKS } from '../../src/perks/perkCatalog.js'
import { RESEARCH_PERKS } from '../../src/perks/researchCatalog.js'
import { gameState } from '../../src/gameState.js'
import { applyPerkPurchase, exportPerkState, grantPerkStars, resetPerkState, restorePerkState } from '../../src/perks/perkState.js'
const cues = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), complete: vi.fn() }))
vi.mock('../../src/audio/perkResearchAudio.js', () => ({
  startPerkResearchAudio: cues.start, stopPerkResearchAudio: cues.stop, completePerkResearchAudio: cues.complete
}))
import { closePerkTree, openPerkTree, openAiPerkTree } from '../../src/ui/perks/perkTree.js'

function dispatchPointer(node, type, pointerType = 'mouse') {
  node.dispatchEvent(new window.PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, isPrimary: true, pointerType }))
}

describe('perk tree overlay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = '<button id="outside">outside</button>'
    gameState.humanPlayer = 'player1'; gameState.gamePaused = false; gameState.multiplayerSession = null
    gameState.buildings = [{ type: 'commandCenter', owner: 'player1', health: 100 }]
    Object.assign(gameState, { gameStarted: true, gameOver: false, gameInstanceId: 'perk-match-test', localPlayerDefeated: false, hostPausedByRemote: false, shadowOfWarEnabled: false, mapEditMode: false, replayMode: false, isSpectator: false, partyStates: [{ partyId: 'player2', owner: 'AI', aiActive: true }] })
    resetPerkState(); grantPerkStars({ owner: 'player1' }, 10)
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  })
  afterEach(() => { closePerkTree(); vi.useRealTimers(); vi.restoreAllMocks() })
  it('[U99935] confirms only a completed local hold, not cancellations or external ownership changes', () => {
    vi.useFakeTimers()
    const overlay = openPerkTree('command')
    const findNode = () => overlay.querySelector('[data-perk-id="cc.base.start"]')
    dispatchPointer(findNode(), 'pointerdown')
    expect(cues.start).toHaveBeenCalledTimes(1)
    dispatchPointer(findNode(), 'pointercancel')
    vi.advanceTimersByTime(2000)
    expect(cues.complete).not.toHaveBeenCalled()
    dispatchPointer(findNode(), 'pointerdown')
    vi.advanceTimersByTime(2000)
    expect(cues.complete).toHaveBeenCalledTimes(1)
    restorePerkState(exportPerkState())
    expect(cues.complete).toHaveBeenCalledTimes(1)
    expect(cues.stop).toHaveBeenCalled()
  })
  it('[U13990] preserves a two-second own purchase hold through identical 100ms perk snapshots', () => {
    vi.useFakeTimers()
    const overlay = openPerkTree('command')
    const findNode = () => overlay.querySelector('[data-perk-id="cc.base.start"]')
    const node = findNode()
    node.click()
    dispatchPointer(node, 'pointerdown')
    for (let i = 0; i < 19; i++) {
      vi.advanceTimersByTime(100)
      restorePerkState(exportPerkState())
      expect(findNode()).toBe(node)
      expect(node.classList.contains('is-holding')).toBe(true)
      expect(node.classList.contains('show-tooltip')).toBe(true)
    }
    expect(exportPerkState().owners.player1.owned).toEqual([])
    vi.advanceTimersByTime(100)
    expect(findNode().classList.contains('is-owned')).toBe(true)
    expect(exportPerkState().owners.player1.spent).toBe(2)
  })

  it.each(['ledger', 'center', 'owner', 'fog', 'match', 'session'])('[U13991] cancels a held purchase when %s actually changes', context => {
    vi.useFakeTimers()
    const overlay = openPerkTree('command')
    const findNode = () => overlay.querySelector('[data-perk-id="cc.base.start"]')
    const node = findNode()
    dispatchPointer(node, 'pointerdown')
    vi.advanceTimersByTime(900)
    expect(node.classList.contains('is-holding')).toBe(true)
    if (context === 'ledger') grantPerkStars({ owner: 'player1' }, 1)
    if (context === 'center') gameState.buildings = []
    if (context === 'owner') gameState.humanPlayer = 'player2'
    if (context === 'fog') gameState.shadowOfWarEnabled = true
    if (context === 'match') gameState.gameInstanceId = 'another-match'
    if (context === 'session') gameState.multiplayerSession = { isRemote: true, localRole: 'client', status: 'connected' }
    if (context === 'fog') document.dispatchEvent(new Event('change'))
    else if (context === 'session') document.dispatchEvent(new Event('multiplayerSessionChanged'))
    else restorePerkState(exportPerkState())
    expect(node.classList.contains('is-holding')).toBe(false)
    expect(findNode()).not.toBe(node)
    vi.advanceTimersByTime(2000)
    expect(exportPerkState().owners.player1.spent).toBe(0)
    expect(exportPerkState().owners.player2?.spent || 0).toBe(0)
  })

  it('[U13992] rechecks an unnotified match change at the hold deadline and ignores detached nodes', () => {
    vi.useFakeTimers()
    const overlay = openPerkTree('command')
    const node = overlay.querySelector('[data-perk-id="cc.base.start"]')
    dispatchPointer(node, 'pointerdown')
    vi.advanceTimersByTime(1999)
    gameState.gameInstanceId = 'another-match'
    vi.advanceTimersByTime(1)
    expect(exportPerkState().owners.player1.spent).toBe(0)
    expect(node.classList.contains('is-holding')).toBe(false)
    expect(overlay.querySelector('[data-perk-id="cc.base.start"]')).not.toBe(node)
    dispatchPointer(node, 'pointerdown')
    vi.advanceTimersByTime(2000)
    expect(exportPerkState().owners.player1.spent).toBe(0)
  })

  it('[U13993] keeps unchanged AI inspection nodes stable but a fog snapshot still removes the read-only dialog', () => {
    const overlay = openAiPerkTree('command', 'player2')
    const node = overlay.querySelector('[data-perk-id="cc.base.start"]')
    node.click()
    restorePerkState(exportPerkState())
    expect(overlay.querySelector('[data-perk-id="cc.base.start"]')).toBe(node)
    expect(node.classList.contains('show-tooltip')).toBe(true)
    gameState.shadowOfWarEnabled = true
    restorePerkState(exportPerkState())
    expect(document.querySelector('.perk-tree-overlay')).toBeNull()
  })

  it('[U13980] inspects only the chosen AI ledger and never purchases or initializes one', () => {
    vi.useFakeTimers()
    gameState.buildings.push({ type: 'technologyResearchCenter', owner: 'player2', health: 100 })
    grantPerkStars({ owner: 'player2' }, 12)
    expect(applyPerkPurchase('player2', 'tc.foundation').ok).toBe(true)
    const before = exportPerkState()
    const overlay = openAiPerkTree('research', 'player2')
    expect(overlay.dataset.perkInspectionOwner).toBe('player2')
    expect(overlay.querySelector('.perk-ledger').textContent).toContain(`${before.owners.player2.earned - before.owners.player2.spent} available`)
    expect(overlay.querySelector('[data-perk-id="tc.foundation"]').classList.contains('is-owned')).toBe(true)
    const node = overlay.querySelector('.perk-node.is-available')
    expect(node).toBeTruthy()
    node.click()
    expect(node.querySelector('.perk-tooltip__hold')).toBeNull()
    expect(node.querySelector('.perk-node__progress')).toBeNull()
    dispatchPointer(node, 'pointerdown')
    node.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
    vi.advanceTimersByTime(2500)
    expect(node.classList.contains('is-holding')).toBe(false)
    expect(exportPerkState()).toEqual(before)
    closePerkTree()
    gameState.partyStates.push({ partyId: 'player3', owner: 'AI', aiActive: true })
    openAiPerkTree('command', 'player3')
    expect(exportPerkState()).toEqual(before)
  })

  it('[U13981] refuses fogged, human, unknown or own parties and revokes an open inspection on fog change', () => {
    vi.useFakeTimers()
    const party = gameState.partyStates[0]
    gameState.shadowOfWarEnabled = true
    expect(openAiPerkTree('command', 'player2')).toBeNull()
    gameState.shadowOfWarEnabled = false
    expect(openAiPerkTree('command', 'unknown')).toBeNull()
    expect(openAiPerkTree('command', 'player')).toBeNull()
    party.owner = 'Human'; party.aiActive = false
    expect(openAiPerkTree('command', 'player2')).toBeNull()
    party.owner = 'AI'; party.aiActive = true
    expect(openAiPerkTree('command', 'player2')).toBeTruthy()
    gameState.shadowOfWarEnabled = true
    document.dispatchEvent(new Event('change'))
    expect(document.querySelector('.perk-tree-overlay')).toBeNull()
    gameState.shadowOfWarEnabled = false
    expect(openAiPerkTree('command', 'player2')).toBeTruthy()
    gameState.shadowOfWarEnabled = true
    vi.advanceTimersByTime(32)
    expect(document.querySelector('.perk-tree-overlay')).toBeNull()
  })

  it('[U13982] closes inspection when party ownership changes and reopens the local purchase tree normally', () => {
    const party = gameState.partyStates[0]
    openAiPerkTree('command', 'player2')
    party.owner = 'Human'; party.aiActive = false
    document.dispatchEvent(new Event('partyOwnershipChanged'))
    expect(document.querySelector('.perk-tree-overlay')).toBeNull()
    party.owner = 'AI'; party.aiActive = true
    const inspection = openAiPerkTree('command', 'player2')
    const own = openPerkTree('command')
    expect(own).not.toBe(inspection)
    expect(own.dataset.perkInspectionOwner).toBeUndefined()
    expect(own.querySelector('.perk-node__progress')).toBeTruthy()
  })

  it('[U07390] opens and focuses the requested patrol perk in an existing or new tree', () => {
    const overlay = openPerkTree('command', 'cc.unit.do.patrol')
    const patrol = overlay.querySelector('[data-perk-id="cc.unit.do.patrol"]')
    expect(document.activeElement).toBe(patrol)
    expect(patrol.classList.contains('show-tooltip')).toBe(true)
    expect(openPerkTree('command', 'cc.unit.do.patrol')).toBe(overlay)
  })
  it('[U07291] renders every catalog node, ledger and purchasable state, and pauses single player', () => {
    openPerkTree()
    expect(document.querySelectorAll('.perk-node')).toHaveLength(40)
    expect(document.querySelector('[data-perk-id="cc.base.start"]')?.classList.contains('is-available')).toBe(true)
    expect(document.querySelector('.perk-ledger').textContent).toContain('10 available')
    expect(gameState.gamePaused).toBe(true)
  })
  it('[U07292] refreshes owned and auto-granted node states after a purchase', () => {
    openPerkTree(); applyPerkPurchase('player1', 'cc.base.start', 2)
    expect(document.querySelector('[data-perk-id="cc.base.start"]')?.classList.contains('is-owned')).toBe(true)
    expect(document.querySelector('[data-perk-id="cc.base.if.economy"]')?.classList.contains('is-owned')).toBe(true)
    expect(document.querySelector('.perk-ledger').textContent).toContain('8 available')
  })
  it('[U07293] renders view-only state without a living Command Center', () => {
    gameState.buildings = []; openPerkTree()
    expect(document.querySelector('.perk-tree__cc-state').textContent).toContain('View only')
    const node = document.querySelector('[data-perk-id="cc.base.start"]')
    expect(node.classList.contains('is-no-command-center')).toBe(true)
    node.click()
    expect(node.querySelector('.perk-tooltip__hold').textContent).toBe('Hold for 2s to unlock!')
    expect(node.querySelector('.perk-tooltip__state').textContent).toContain('Rebuild the Command Center')
    dispatchPointer(node, 'pointerdown')
    expect(node.classList.contains('is-holding')).toBe(false)
  })
  it('[U07304] opens tooltips by pointer-compatible click and closes the previous node', () => {
    openPerkTree()
    const first = document.querySelector('[data-perk-id="cc.base.start"]')
    const second = document.querySelector('[data-perk-id="cc.prod.start"]')
    first.click(); expect(first.classList.contains('show-tooltip')).toBe(true)
    expect(first.querySelector('.perk-tooltip__hold').textContent).toBe('Hold for 2s to unlock!')
    second.click(); expect(first.classList.contains('show-tooltip')).toBe(false)
    expect(second.classList.contains('show-tooltip')).toBe(true)
  })
  it('[U07305] resets an early mouse release and purchases only after a fresh two-second hold', () => {
    vi.useFakeTimers()
    openPerkTree()
    const findNode = () => document.querySelector('[data-perk-id="cc.base.start"]')
    const node = findNode()
    dispatchPointer(node, 'pointerdown')
    expect(node.classList.contains('is-holding')).toBe(true)
    vi.advanceTimersByTime(1500)
    dispatchPointer(node, 'pointerup')
    expect(node.classList.contains('is-holding')).toBe(false)
    vi.advanceTimersByTime(500)
    expect(findNode()).toBe(node)
    dispatchPointer(node, 'pointerdown')
    vi.advanceTimersByTime(1999)
    expect(findNode()).toBe(node)
    vi.advanceTimersByTime(1)
    expect(findNode().classList.contains('is-owned')).toBe(true)
    vi.advanceTimersByTime(2000)
    expect(document.querySelector('.perk-ledger').textContent).toContain('8 available')
  })
  it('[U07397] draws every available research dependency', () => {
    openPerkTree('research')
    expect(document.querySelectorAll('.perk-tree__connectors path')).toHaveLength(RESEARCH_PERKS.flatMap(perk => perk.requires.all).length)
  })
  it('[U09922] keeps the card badge artwork and functional marks without the double-ring decoration overlay', () => {
    // BUG-8026023c409a44949822f87a87841ebb: the decorative ring overlay on the Perks and Tech Center cards is removed.
    const css = readFileSync(resolve('styles/perks.css'), 'utf8')
    const badgeRule = css.match(/\.perk-node__badge\{[^}]*\}/)?.[0] ?? ''
    expect(badgeRule).toContain('width:96px')
    expect(badgeRule).toContain('border-radius:50%')
    expect(badgeRule).not.toMatch(/border:|box-shadow|outline/)
    expect(css).not.toMatch(/@keyframes perk-ring/)
    expect(css).not.toMatch(/\.perk-node__badge\{border-color/)
    expect(css).not.toMatch(/is-available \.perk-node__badge\{[^}]*animation/)
    for (const [tree, perkId] of [['command', 'cc.base.start'], ['research', 'tc.foundation']]) {
      if (tree === 'research') gameState.buildings.push({ type: 'technologyResearchCenter', owner: 'player1', health: 100 })
      openPerkTree(tree)
      const badge = document.querySelector(`[data-perk-id="${perkId}"] .perk-node__badge`)
      expect(badge.querySelector('img')?.getAttribute('src'), tree).toBe(`/images/perks/${perkId}.webp`)
      expect(badge.querySelector('.perk-node__lock'), tree).toBeNull()
      expect(badge.querySelector('.perk-node__progress'), tree).toBeTruthy()
      expect(document.querySelectorAll('.perk-node__badge img'), tree).toHaveLength(tree === 'command' ? 40 : RESEARCH_PERKS.length)
      closePerkTree()
    }
  })
  it('[U07302] draws every command perk dependency and cancels interrupted touch holds', () => {
    vi.useFakeTimers()
    openPerkTree()
    const edges = PERKS.flatMap(perk => perk.requires.all || perk.requires.any)
    expect(document.querySelectorAll('.perk-tree__connectors path')).toHaveLength(edges.length)
    const node = document.querySelector('[data-perk-id="cc.base.start"]')
    dispatchPointer(node, 'pointerdown', 'touch')
    expect(node.classList.contains('is-holding')).toBe(true)
    dispatchPointer(node, 'pointercancel', 'touch')
    expect(node.classList.contains('is-holding')).toBe(false)
    vi.advanceTimersByTime(2000)
    dispatchPointer(node, 'pointerdown', 'touch')
    closePerkTree()
    vi.advanceTimersByTime(2000)
    openPerkTree()
    expect(document.querySelector('[data-perk-id="cc.base.start"]').classList.contains('is-owned')).toBe(false)
  })
})

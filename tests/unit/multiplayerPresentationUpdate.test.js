import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import {
  planMultiplayerPresentationUpdate,
  createPresentationUpdateHost,
  createPresentationUpdateParticipant,
  prepareMultiplayerPresentationStyles
} from '../../src/pwa/multiplayerPresentationUpdate.js'

const digest = value => createHash('sha256').update(value).digest('hex')
const roundId = 'c'.repeat(32)
const before = () => ({
  manifestVersion: 1,
  liveUpdate: true,
  version: '0.128.192',
  commit: 'a'.repeat(8),
  builtAt: '2026-12-22T00:00:00.000Z',
  stateSchemaVersion: 1,
  jsSignature: 'd'.repeat(32),
  coreJsSignature: 'e'.repeat(32),
  update: { kind: 'auto' },
  modules: { 'update-notice': { signature: 'f'.repeat(16), url: '/assets/live-update-abc12345.js' } },
  css: { 'html:0': '/assets/main-old12345.css', 'chunk:style:0': '/assets/sidebar-old12345.css' }
})
const after = () => ({ ...before(), commit: 'b'.repeat(8), version: '0.128.193', builtAt: '2026-12-23T00:00:00.000Z', css: { ...before().css, 'html:0': '/assets/main-new12345.css' } })
const plan = (old = before(), next = after()) => planMultiplayerPresentationUpdate(old, next, { digest })

async function round() {
  let time = 0
  const first = {}, second = {}
  const roster = [first, second]
  const localPlan = await plan()
  const options = { id: roundId, now: () => time, timeoutMs: 100 }
  const host = createPresentationUpdateHost(localPlan, roster, options)
  const a = createPresentationUpdateParticipant(await plan(), host.offer(), options)
  const b = createPresentationUpdateParticipant(await plan(), host.offer(), options)
  return { host, a, b, first, second, roster, tick: value => { time = value } }
}

function readyAll(r) {
  expect(r.host.markLocalReady()).toBe(true)
  expect(r.host.receive(r.first, r.a.ready())).toBe(true)
  expect(r.host.receive(r.second, r.b.ready())).toBe(true)
}

function installAll(r) {
  const commit = r.host.beginCommit(r.roster)
  expect(commit).not.toBeNull()
  expect(r.a.receive(commit)).toBe(true)
  expect(r.b.receive(commit)).toBe(true)
  expect(r.host.markLocalInstalled()).toBe(true)
  expect(r.host.receive(r.first, r.a.installed())).toBe(true)
  expect(r.host.receive(r.second, r.b.installed())).toBe(true)
}

describe('multiplayer presentation-only update plan', () => {
  it('[U09632] uses an identical independently calculated proof regardless of manifest key order', async() => {
    const first = await plan()
    const target = after()
    target.css = Object.fromEntries(Object.entries(target.css).reverse())
    const other = await plan(before(), target)
    expect(first).toEqual(other)
    expect(first.changes).toEqual([['/assets/main-old12345.css', '/assets/main-new12345.css']])
    expect(first.proof).toMatch(/^[a-f0-9]{64}$/)
  })

  it('[U09633] accepts a known running baseline that previously required a reload', async() => {
    expect(await plan({ ...before(), update: { kind: 'breaking' } }, after())).not.toBeNull()
  })

  it.each([
    { liveUpdate: false }, { manifestVersion: 2 }, { stateSchemaVersion: 2 }, { jsSignature: '1'.repeat(32) },
    { coreJsSignature: '' }, { update: { kind: 'breaking' } }, { modules: {} },
    { modules: { 'update-notice': { signature: '1'.repeat(16), url: '/assets/live-update-abc12345.js' } } },
    { css: {} }, { css: { 'html:0': 'https://example.invalid/x.css', 'chunk:style:0': '/assets/sidebar-old12345.css' } },
    { css: { 'html:0': '/assets/../main-new12345.css', 'chunk:style:0': '/assets/sidebar-old12345.css' } },
    { builtAt: '2026-12-21T00:00:00.000Z' }, { commit: 'a'.repeat(8) }, { version: '0.127.999' }
  ])('[U09634] defers unsupported or unsafe manifest change %#', async patch => {
    expect(await plan(before(), { ...after(), ...patch })).toBeNull()
  })

  it('[U09595] rejects a conflicting change to a shared physical stylesheet', async() => {
    const old = before()
    const next = after()
    old.css['chunk:style:0'] = old.css['html:0']
    next.css['chunk:style:0'] = old.css['html:0']
    expect(await plan(old, next)).toBeNull()
  })

  it('[U09596] fails closed without a cryptographic digest', async() => {
    expect(await planMultiplayerPresentationUpdate(before(), after(), { digest: () => { throw new Error('insecure origin') } })).toBeNull()
  })

  it('[U09597] does not allow a peer plan that has the same commit but different stylesheet contents', async() => {
    const host = createPresentationUpdateHost(await plan(), [{}], { id: roundId })
    const target = after()
    target.css['html:0'] = '/assets/main-another1.css'
    expect(createPresentationUpdateParticipant(await plan(before(), target), host.offer())).toBeNull()
  })
})

describe('presentation update consent and receipt coordination', () => {
  it('[U09598] does not begin commit until all approved participants and the host are ready, and waits for all installation receipts', async() => {
    const r = await round()
    expect(r.host.beginCommit(r.roster)).toBeNull()
    expect(r.host.receive(r.first, r.a.ready())).toBe(true)
    expect(r.host.markLocalReady()).toBe(true)
    expect(r.host.beginCommit(r.roster)).toBeNull()
    expect(r.host.receive(r.second, r.b.ready())).toBe(true)
    const commit = r.host.beginCommit(r.roster)
    expect(commit).not.toBeNull()
    expect(r.a.receive(commit)).toBe(true)
    expect(r.b.receive(commit)).toBe(true)
    expect(r.host.finalize(r.roster)).toBeNull()
    expect(r.host.receive(r.first, r.a.installed())).toBe(true)
    expect(r.host.markLocalInstalled()).toBe(true)
    expect(r.host.finalize(r.roster)).toBeNull()
    expect(r.host.receive(r.second, r.b.installed())).toBe(true)
    expect(r.host.status().phase).toBe('committing')
    const finalize = r.host.finalize(r.roster)
    expect(r.a.receive(finalize)).toBe(true)
    expect(r.b.receive(finalize)).toBe(true)
    expect(r.host.release(r.roster)).toBeNull()
    expect(r.host.receive(r.first, r.a.finalized())).toBe(true)
    expect(r.host.markLocalFinalized()).toBe(true)
    expect(r.host.release(r.roster)).toBeNull()
    expect(r.host.receive(r.second, r.b.finalized())).toBe(true)
    const release = r.host.release(r.roster)
    expect(r.a.receive(release)).toBe(true)
    expect(r.b.receive(release)).toBe(true)
    expect([r.host, r.a, r.b].map(round => round.status().phase)).toEqual(['complete', 'complete', 'complete'])
  })

  it('[U09599] rejects unknown transport, wrong proof, stale round, duplicate and out-of-order receipts', async() => {
    const r = await round()
    const receipt = r.a.ready()
    expect(r.host.receive({}, receipt)).toBe(false)
    expect(r.host.receive(r.first, { ...receipt, proof: '0'.repeat(64) })).toBe(false)
    expect(r.host.receive(r.first, { ...receipt, id: '0'.repeat(32) })).toBe(false)
    expect(r.host.receive(r.first, { ...receipt, type: 'installed' })).toBe(false)
    expect(r.host.receive(r.first, { ...receipt, url: 'https://example.invalid' })).toBe(false)
    expect(r.host.receive(r.first, receipt)).toBe(true)
    expect(r.host.receive(r.first, receipt)).toBe(false)
    expect(r.a.receive({ ...r.host.offer(), type: 'finalize' })).toBe(false)
  })

  it('[U09635] defers if a participant declines before the activation barrier', async() => {
    const r = await round()
    expect(r.host.receive(r.first, r.a.defer())).toBe(true)
    expect(r.host.status()).toMatchObject({ phase: 'deferred', rollback: false })
    expect(r.b.receive(r.host.deferredPacket())).toBe(true)
    expect(r.b.status()).toEqual({ phase: 'deferred', rollback: false })
    expect(r.host.beginCommit(r.roster)).toBeNull()
  })

  it('[U09636] defers and requests rollback when an exact session disconnects after provisional installation', async() => {
    const r = await round()
    readyAll(r)
    installAll(r)
    expect(r.host.finalize([r.first, {}])).toBeNull()
    expect(r.host.status()).toMatchObject({ phase: 'deferred', rollback: true })
    expect(r.a.receive(r.host.deferredPacket())).toBe(true)
    expect(r.a.status()).toEqual({ phase: 'deferred', rollback: true })
    expect(r.b.defer()).not.toBeNull()
    expect(r.b.status()).toEqual({ phase: 'deferred', rollback: true })
  })

  it('[U09637] defers on membership changes before installation without rollback', async() => {
    const r = await round()
    readyAll(r)
    expect(r.host.beginCommit([...r.roster, {}])).toBeNull()
    expect(r.host.status()).toMatchObject({ phase: 'deferred', rollback: false })
  })

  it('[U09638] requires recovery rather than rollback or release once a commit decision has been made and a peer is lost', async() => {
    const r = await round()
    readyAll(r)
    installAll(r)
    const finalize = r.host.finalize(r.roster)
    expect(r.a.receive(finalize)).toBe(true)
    expect(r.host.receive(r.first, r.a.finalized())).toBe(true)
    expect(r.host.markLocalFinalized()).toBe(true)
    expect(r.host.release([r.first])).toBeNull()
    expect(r.host.status()).toMatchObject({ phase: 'recovery-required', rollback: false })
    expect(r.host.deferredPacket()).toBeNull()
    r.tick(100)
    expect(r.a.expire()).toBe(true)
    expect(r.a.status()).toEqual({ phase: 'recovery-required', rollback: false })
  })

  it('[U09639] has a bounded deadline and cannot finalize a timed-out provisional installation', async() => {
    const r = await round()
    readyAll(r)
    installAll(r)
    r.tick(100)
    expect(r.host.finalize(r.roster)).toBeNull()
    expect(r.host.status()).toMatchObject({ phase: 'deferred', rollback: true })
    expect(r.a.expire()).toBe(true)
    expect(r.a.status()).toEqual({ phase: 'deferred', rollback: true })
    expect(r.a.receive({ ...r.host.offer(), type: 'finalize' })).toBe(false)
  })
})


describe('reversible provisional stylesheet installation', () => {
  afterEach(() => { document.head.innerHTML = '' })
  it('[U09640] stages inactive, provisionally installs, and restores original media without downloading again', async() => {
    document.head.innerHTML = '<link rel="stylesheet" media="screen" href="/assets/main-old12345.css">'
    const old = document.head.querySelector('link')
    const pending = prepareMultiplayerPresentationStyles(document, await plan())
    const fresh = document.head.querySelectorAll('link')[1]
    expect(old.media).toBe('screen')
    expect(fresh.media).toBe('not all')
    fresh.dispatchEvent(new Event('load'))
    const styles = await pending
    expect(styles.status()).toBe('ready')
    styles.install()
    expect(old.isConnected).toBe(true)
    expect(old.media).toBe('not all')
    expect(fresh.media).toBe('screen')
    expect(styles.rollback()).toBe(true)
    expect(old.media).toBe('screen')
    expect(fresh.isConnected).toBe(false)
    expect(styles.finalize()).toBe(false)
  })

  it('[U09641] retains the old stylesheet until finalization after provisional installation', async() => {
    document.head.innerHTML = '<link rel="stylesheet" href="/assets/main-old12345.css">'
    const old = document.head.querySelector('link')
    const pending = prepareMultiplayerPresentationStyles(document, await plan())
    const fresh = document.head.querySelectorAll('link')[1]
    fresh.dispatchEvent(new Event('load'))
    const styles = await pending
    styles.install()
    expect(fresh.getAttribute('media')).toBeNull()
    expect(old.isConnected).toBe(true)
    expect(styles.finalize()).toBe(true)
    expect(old.isConnected).toBe(false)
    expect(fresh.isConnected).toBe(true)
    expect(styles.rollback()).toBe(false)
  })

  it('[U09642] discards staged sheets on load failure while preserving original', async() => {
    document.head.innerHTML = '<link rel="stylesheet" href="/assets/main-old12345.css">'
    const old = document.head.querySelector('link')
    const pending = prepareMultiplayerPresentationStyles(document, await plan())
    document.head.querySelectorAll('link')[1].dispatchEvent(new Event('error'))
    await expect(pending).rejects.toThrow('failed to stage')
    expect(document.head.querySelectorAll('link')).toHaveLength(1)
    expect(old.getAttribute('media')).toBeNull()
  })

  it('[U09643] refuses missing and externally linked stylesheets rather than partially updating', async() => {
    document.head.innerHTML = '<link rel="stylesheet" href="https://example.invalid/assets/main-old12345.css">'
    await expect(prepareMultiplayerPresentationStyles(document, await plan())).rejects.toThrow('not uniquely active')
    expect(document.head.querySelectorAll('link')).toHaveLength(1)
  })

  it('[U09644] detects an unrelated change to the original before provisional installation', async() => {
    document.head.innerHTML = '<link rel="stylesheet" href="/assets/main-old12345.css">'
    const old = document.head.querySelector('link')
    const pending = prepareMultiplayerPresentationStyles(document, await plan())
    const fresh = document.head.querySelectorAll('link')[1]
    fresh.dispatchEvent(new Event('load'))
    const styles = await pending
    old.setAttribute('media', 'print')
    expect(() => styles.install()).toThrow('Active styles changed')
    expect(old.media).toBe('print')
    expect(fresh.isConnected).toBe(false)
  })
})

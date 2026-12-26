import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { makeRecord, serialize } from '../../scripts/todo.mjs'
import { mergeShard, reconcileIndices } from '../../scripts/todo-merge.mjs'
import { parseRecords } from '../../src/todo/schema.js'

const at = '2026-12-26T00:00:00.000Z'
const id = n => `FEAT-${String(n).padStart(31, '0')}0`
const prompt = n => String(n).padStart(32, '0')
const make = (n, index) => makeRecord({
  index, type: 'feature', title: `Ticket ${n}`, description: 'Description',
  subsystem: 'Test', status: 'READY', complexity: 'S', acceptanceCriteria: ['Requirement']
}, id(n), at)
const raw = rows => serialize([...rows])
const merge = (a, b, c) => parseRecords(mergeShard(raw(a), raw(b), raw(c), '0'))

it('[U13000] merges independent ticket edits in one shard', () => {
  const a = make(1, 1), b = make(2, 2)
  const result = merge([a, b], [{ ...a, priority: 'high' }, b], [a, { ...b, complexity: 'M' }])
  expect(result).toEqual([{ ...a, priority: 'high' }, { ...b, complexity: 'M' }])
})

it('[U13001] merges disjoint fields and both prompt histories for one ticket', () => {
  const a = make(1, 1)
  const [result] = merge([a],
    [{ ...a, priority: 'high', promptIds: [prompt(1)], updatedAt: '2026-12-26T00:00:01.000Z' }],
    [{ ...a, complexity: 'M', promptIds: [prompt(2)], updatedAt: '2026-12-26T00:00:02.000Z' }])
  expect(result).toMatchObject({ priority: 'high', complexity: 'M', promptIds: [prompt(1), prompt(2)], updatedAt: '2026-12-26T00:00:02.000Z' })
})

it('[U13002] refuses conflicting field edits, record deletion and revision regression', () => {
  const a = make(1, 1)
  expect(() => merge([a], [{ ...a, priority: 'high' }], [{ ...a, priority: 'low' }])).toThrow('priority')
  expect(() => merge([a], [], [a])).toThrow('deletion')
  expect(() => merge([{ ...a, revision: 1 }], [a], [{ ...a, revision: 1 }])).toThrow('revision regression')
})

it('[U13003] refuses incompatible requirement revision and verification', () => {
  const a = { ...make(1, 1), status: 'IMPLEMENTED', revision: 1 }
  const verified = { ...a, verificationStatus: 'PASSED', lastVerifiedRevision: 1, verificationHistory: [{ revision: 1, status: 'PASSED', at }] }
  expect(() => merge([a], [{ ...a, acceptanceCriteria: ['Updated'] }], [verified])).toThrow('requirements versus verification')
})

it('[U13004] preserves upstream indexes and renumbers only new colliding tickets across shards', () => {
  const upstream = [make(1, 1), make(2, 2)]
  const incoming = [make(3, 2), makeRecord({ ...make(4, 2), id: undefined }, 'FEAT-00000000000000000000000000000005', at), make(5, 6)]
  const result = reconcileIndices([...upstream, ...incoming], upstream)
  expect(result.changes).toEqual([{ id: incoming[1].id, from: 2, to: 7 }, { id: id(3), from: 2, to: 8 }])
  expect(result.records.slice(0, 2)).toEqual(upstream)
  expect(() => reconcileIndices([{ ...upstream[0], index: 10 }, upstream[1]], upstream)).toThrow('existing index changed')
})

it('[U13006] explicit same-ID reconciliation retains independent records and both prompt histories', () => {
  const a = make(1, 1), b = make(2, 2)
  const ours = { ...a, priority: 'high', promptIds: [prompt(1)] }
  const theirs = { ...a, priority: 'low', promptIds: [prompt(2)] }
  const resolved = { ...a, priority: 'high', promptIds: [prompt(1), prompt(2)] }
  const result = parseRecords(mergeShard(raw([a, b]), raw([ours, b]), raw([theirs, { ...b, complexity: 'M' }]), '0', { [a.id]: resolved }))
  expect(result).toEqual([resolved, { ...b, complexity: 'M' }])
  expect(() => mergeShard(raw([a]), raw([ours]), raw([theirs]), '0', { [a.id]: ours })).toThrow('dropped promptIds')
})

it('[U13005] the actual Git rebase merges two edits to adjacent JSONL records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfb-todo-merge-'))
  const shard = 'TODO/records/0.jsonl'
  const file = join(dir, shard)
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  try {
    mkdirSync(join(dir, 'TODO/records'), { recursive: true })
    const script = resolve('scripts/todo-merge.mjs')
    git('init', '-b', 'dev')
    git('config', 'user.name', 'TODO fixture')
    git('config', 'user.email', 'todo@example.invalid')
    git('config', 'merge.cfb-todo-records.driver', `node "${script}" merge-shard %O %A %B %P`)
    writeFileSync(join(dir, '.gitattributes'), 'TODO/records/*.jsonl merge=cfb-todo-records\n')
    const a = make(1, 1), b = make(2, 2)
    writeFileSync(file, raw([a, b]))
    git('add', '.')
    git('commit', '-m', 'base')
    git('switch', '-c', 'agent')
    writeFileSync(file, raw([{ ...a, priority: 'high' }, b]))
    git('commit', '-am', 'agent edits ticket 1')
    git('switch', 'dev')
    writeFileSync(file, raw([a, { ...b, complexity: 'M' }]))
    git('commit', '-am', 'dev edits ticket 2')
    git('switch', 'agent')
    git('rebase', 'dev')
    expect(parseRecords(readFileSync(file, 'utf8'))).toEqual([{ ...a, priority: 'high' }, { ...b, complexity: 'M' }])
    expect(git('ls-files', '-u')).toBe('')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

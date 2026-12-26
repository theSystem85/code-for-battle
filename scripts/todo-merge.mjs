#!/usr/bin/env node
// Record-aware Git merge for the canonical TODO shards. No network writes.
import { execFileSync } from 'node:child_process'
import process from 'node:process'
import console from 'node:console'
import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseRecords, SHARDS, shardFor, validateRecord } from '../src/todo/schema.js'
import { serialize, validateTodos } from './todo.mjs'

const equal = isDeepStrictEqual
const immutable = ['id', 'index', 'schemaVersion', 'createdAt']
const appendOnly = new Set(['promptIds', 'clarificationPromptIds', 'implementationNotes', 'verificationNotes'])
const lifecycle = new Set(['status', 'revision', 'verificationStatus', 'lastVerifiedRevision', 'verificationHistory'])
const pathPattern = /^TODO\/records\/([0-7])\.jsonl$/
const fail = (id, field) => { throw new Error(`TODO ${id}: conflicting ${field}; reconcile this record against the latest revision`) }

function indexed(records, shard) {
  const result = new Map()
  for (const record of records) {
    validateRecord(record)
    if (result.has(record.id) || (shard !== undefined && shardFor(record.id) !== shard)) fail(record.id, 'duplicate or misplaced ID')
    result.set(record.id, record)
  }
  return result
}

const isPrefix = (base, side) => base.length <= side.length && base.every((entry, i) => equal(entry, side[i]))

function mergeAppend(id, key, base, ours, theirs) {
  base ??= []; ours ??= []; theirs ??= []
  if (![base, ours, theirs].every(Array.isArray) || !isPrefix(base, ours) || !isPrefix(base, theirs)) fail(id, key)
  return [...ours, ...theirs.slice(base.length).filter(entry => !ours.some(other => equal(entry, other)))]
}

function assertPreserved(base, side) {
  if (!side) fail(base.id, 'record deletion')
  for (const key of immutable) if (!equal(base[key], side[key])) fail(base.id, key)
  if (side.revision < base.revision) fail(base.id, 'revision regression')
  for (const key of ['promptIds', 'clarificationPromptIds', 'verificationHistory']) {
    if (!isPrefix(base[key], side[key])) fail(base.id, key)
  }
}

function mergeExisting(base, ours, theirs) {
  const id = base.id
  assertPreserved(base, ours)
  assertPreserved(base, theirs)
  if (equal(ours, theirs)) return ours
  if (equal(ours, base)) return theirs
  if (equal(theirs, base)) return ours
  const keys = new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)])
  const oursLife = [...lifecycle].some(key => !equal(ours[key], base[key]))
  const theirsLife = [...lifecycle].some(key => !equal(theirs[key], base[key]))
  if (oursLife && theirsLife && [...lifecycle].some(key => !equal(ours[key], theirs[key]))) fail(id, 'lifecycle or verification')
  // Verification cannot certify a simultaneously changed requirement.
  const scope = ['title', 'description', 'acceptanceCriteria', 'questions', 'questionInputs', 'manualTestPlan']
  const changesScope = side => scope.some(key => !equal(side[key], base[key]))
  const changedVerification = side => !equal(side.verificationHistory, base.verificationHistory)
  if ((changesScope(ours) && changedVerification(theirs)) || (changesScope(theirs) && changedVerification(ours))) fail(id, 'requirements versus verification')
  const result = {}
  for (const key of keys) {
    const a = ours[key], b = theirs[key], old = base[key]
    if (key === 'updatedAt') result[key] = a > b ? a : b
    else if (equal(a, b) || equal(b, old)) result[key] = a
    else if (equal(a, old)) result[key] = b
    else if (appendOnly.has(key)) result[key] = mergeAppend(id, key, old, a, b)
    else fail(id, key)
    if (result[key] === undefined) delete result[key]
  }
  return validateRecord(result)
}

/** Merge by stable identity, not line position. Never silently delete or overwrite a record. */
export function mergeShard(baseText, oursText, theirsText, shard, resolutions = {}) {
  const base = indexed(parseRecords(baseText), shard)
  const ours = indexed(parseRecords(oursText), shard)
  const theirs = indexed(parseRecords(theirsText), shard)
  const ids = new Set([...base.keys(), ...ours.keys(), ...theirs.keys()])
  const merged = []
  const consumed = new Set()
  for (const id of ids) {
    const old = base.get(id), a = ours.get(id), b = theirs.get(id)
    try {
      if (old) merged.push(mergeExisting(old, a, b))
      else if (a && b && !equal(a, b)) fail(id, 'two different new records with the same ID')
      else merged.push(a ?? b)
    } catch (error) {
      if (!old || !a || !b || !Object.hasOwn(resolutions, id)) throw error
      const resolved = validateRecord(resolutions[id])
      assertPreserved(old, resolved)
      if (resolved.revision < Math.max(a.revision, b.revision)) fail(id, 'resolution revision regression')
      for (const key of ['promptIds', 'clarificationPromptIds', 'verificationHistory']) {
        if ([...a[key], ...b[key]].some(entry => !resolved[key].some(other => equal(entry, other)))) fail(id, `resolution dropped ${key}`)
      }
      if (resolved.verificationHistory.some(entry => ![...a.verificationHistory, ...b.verificationHistory].some(other => equal(entry, other)))) fail(id, 'resolution invented verification evidence')
      consumed.add(id)
      merged.push(resolved)
    }
  }
  for (const id of Object.keys(resolutions)) if (!consumed.has(id)) fail(id, 'resolution was not required')
  return serialize(merged)
}

/** Preserve every upstream index. Renumber only newly added IDs which collide. */
export function reconcileIndices(currentRecords, upstreamRecords) {
  const current = indexed(currentRecords)
  const upstream = indexed(upstreamRecords)
  const used = new Set()
  let high = Math.max(0, ...currentRecords.map(record => record.index ?? 0), ...upstreamRecords.map(record => record.index ?? 0))
  const changes = []
  for (const record of upstream.values()) {
    if (!current.has(record.id)) fail(record.id, 'missing upstream record')
    if (!equal(current.get(record.id).index, record.index)) fail(record.id, 'existing index changed')
    if (record.index !== undefined) {
      if (used.has(record.index)) fail(record.id, 'upstream duplicate index')
      used.add(record.index)
    }
  }
  const additions = [...current.values()].filter(record => !upstream.has(record.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  for (const record of additions) {
    if (record.index === undefined) continue
    if (used.has(record.index)) {
      const updated = { ...record, index: ++high }
      changes.push({ id: record.id, from: record.index, to: updated.index })
      current.set(record.id, validateRecord(updated))
      used.add(updated.index)
    } else used.add(record.index)
  }
  return { records: [...current.values()], changes }
}

const git = args => execFileSync('git', args, { encoding: 'utf8' })
const shardPath = shard => `TODO/records/${shard}.jsonl`
const driver = 'node scripts/todo-merge.mjs merge-shard %O %A %B %P'

function assignIndices(upstream) {
  if (!upstream) throw new Error('Provide the current target ref, e.g. origin/dev')
  if (git(['ls-files', '-u']).trim()) throw new Error('Resolve Git conflicts first')
  const all = SHARDS.flatMap(shard => parseRecords(readFileSync(shardPath(shard), 'utf8')))
  const target = SHARDS.flatMap(shard => parseRecords(git(['show', `${upstream}:${shardPath(shard)}`])))
  const result = reconcileIndices(all, target)
  validateTodos(result.records)
  const touched = new Set(result.changes.map(change => shardFor(change.id)))
  for (const shard of touched) writeFileSync(shardPath(shard), serialize(result.records.filter(record => shardFor(record.id) === shard)))
  return result.changes
}

function configure() {
  // Repository-local only; leaves global configuration and every other driver unchanged.
  git(['config', '--local', 'merge.cfb-todo-records.name', 'CFB canonical TODO record merge'])
  git(['config', '--local', 'merge.cfb-todo-records.driver', driver])
}

function main([command, ...args]) {
  if (command === 'merge-shard') {
    const [base, ours, theirs, path] = args
    const shard = pathPattern.exec(path ?? '')?.[1]
    if (!shard) throw new Error('Expected canonical TODO shard path')
    const result = mergeShard(readFileSync(base, 'utf8'), readFileSync(ours, 'utf8'), readFileSync(theirs, 'utf8'), shard)
    writeFileSync(ours, result)
  } else if (command === 'resolve-shard') {
    const [path, file] = args
    const shard = pathPattern.exec(path ?? '')?.[1]
    if (!shard || !file) throw new Error('Provide the conflicted canonical shard and explicit per-ID JSON resolutions')
    const result = mergeShard(git(['show', `:1:${path}`]), git(['show', `:2:${path}`]), git(['show', `:3:${path}`]), shard, JSON.parse(readFileSync(file, 'utf8')))
    writeFileSync(path, result)
    console.log(`Resolved ${path}; review and git add only this shard before continuing`)
  } else if (command === 'configure') configure()
  else if (command === 'reconcile-indexes') console.log(JSON.stringify(assignIndices(args[0]), null, 2))
  else throw new Error('Usage: todo-merge.mjs configure | merge-shard BASE OURS THEIRS PATH | resolve-shard PATH RESOLUTIONS.json | reconcile-indexes UPSTREAM')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)) } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

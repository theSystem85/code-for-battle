#!/usr/bin/env node
// Map files changed against origin/dev onto Playwright specs, always include
// the @smoke set, and skip @quarantine and @perf. TEST-fe7e7646a7764942b85cf2bba9f0f8e6
//
//   node scripts/e2e-affected.mjs [--dry-run] [--base origin/dev]
//
// Filename heuristic: a spec matches a changed src file when its filename
// contains the source basename, or a non-generic part of that basename at
// least five letters long. Import heuristic: the spec imports or requires
// that module, or mentions its src/ path. Changed tests/e2e/*.test.js files
// are included themselves. Tags are read from the test title and from the
// Playwright tag option on that test() call.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findTestDeclarations } from './test-ids.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SMOKE_TAG = '@smoke'
export const EXCLUDED_TAGS = ['@quarantine', '@perf']

// Short or very common words that would pull in unrelated specs.
const GENERIC = new Set([
  'index', 'utils', 'util', 'helpers', 'helper', 'test', 'tests', 'main',
  'game', 'state', 'manager', 'system', 'common', 'shared', 'base', 'core',
  'data', 'types', 'config', 'constants', 'setup', 'update', 'render',
  'panel', 'modal', 'button', 'buttons', 'building', 'buildings', 'unit',
  'units', 'input', 'style', 'styles', 'view', 'views', 'model', 'models'
])

export function splitIdentifier(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .map(part => part.toLowerCase())
    .filter(part => part.length >= 5 && !GENERIC.has(part))
}

export function sourceKeywords(filePath) {
  const normalized = filePath.replace(/\\/g, '/')
  const base = normalized.split('/').pop().replace(/\.[^.]+$/, '')
  return splitIdentifier(base)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function specFilenameMatches(specFile, sourceFile) {
  const specName = specFile.split('/').pop().replace(/\.test\.js$/i, '').toLowerCase()
  const parts = sourceKeywords(sourceFile)
  if (!parts.length) return false
  const compact = parts.join('')
  if (compact.length >= 5 && specName.includes(compact)) return true
  return parts.some(part => specName.includes(part))
}

export function specImportsSource(specSource, sourceFile) {
  const normalized = sourceFile.replace(/\\/g, '/')
  if (specSource.includes(normalized)) return true
  const base = normalized.split('/').pop().replace(/\.[^.]+$/, '')
  const pattern = new RegExp(`(?:from|import|require)\\s*\\(?\\s*['"][^'"]*${escapeRegExp(base)}(?:\\.js)?['"]`)
  return pattern.test(specSource)
}

export function specMatchesSource(specFile, specSource, sourceFile) {
  const normalized = sourceFile.replace(/\\/g, '/')
  if (!normalized.startsWith('src/')) return false
  return specFilenameMatches(specFile, normalized) || specImportsSource(specSource, normalized)
}

function skipTrivia(source, pos) {
  let j = pos
  const n = source.length
  while (j < n) {
    if (/\s/.test(source[j])) { j++; continue }
    if (source.startsWith('//', j)) {
      const end = source.indexOf('\n', j)
      j = end < 0 ? n : end + 1
      continue
    }
    if (source.startsWith('/*', j)) {
      const end = source.indexOf('*/', j + 2)
      j = end < 0 ? n : end + 2
      continue
    }
    break
  }
  return j
}

function endOfLiteral(source, contentStart) {
  const quote = source[contentStart - 1]
  let j = contentStart
  while (j < source.length) {
    if (source[j] === '\\') { j += 2; continue }
    if (source[j] === quote) return j + 1
    j++
  }
  return j
}

function matchingBrace(source, openIndex) {
  let depth = 0
  let j = openIndex
  while (j < source.length) {
    const ch = source[j]
    if (ch === '"' || ch === '\'' || ch === '`') { j = endOfLiteral(source, j + 1); continue }
    if (source.startsWith('//', j) || source.startsWith('/*', j)) { j = skipTrivia(source, j); continue }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return j
    }
    j++
  }
  return source.length - 1
}

export function tagsAfterTitle(source, contentStart, title) {
  const fromTitle = title.match(/@[\w-]+/g) || []
  const after = endOfLiteral(source, contentStart)
  let j = skipTrivia(source, after)
  if (source[j] !== ',') return [...new Set(fromTitle)]
  j = skipTrivia(source, j + 1)
  if (source[j] !== '{') return [...new Set(fromTitle)]
  const end = matchingBrace(source, j)
  const body = source.slice(j, end + 1)
  const tagMatch = body.match(/tag\s*:\s*(\[[\s\S]*?\]|'(?:\\'|[^'])*'|"(?:\\"|[^"])*")/)
  const optionTags = []
  if (tagMatch) {
    optionTags.push(...(tagMatch[1].match(/@[\w-]+/g) || []))
  }
  return [...new Set([...fromTitle, ...optionTags])]
}

export function parseSpecTests(source) {
  return findTestDeclarations(source).map(decl => {
    const tags = tagsAfterTitle(source, decl.index, decl.title)
    const idMatch = /^\[([UE]\d{5})\] /.exec(decl.title)
    return {
      id: idMatch ? idMatch[1] : null,
      title: decl.title,
      tags,
      line: decl.line
    }
  }).filter(test => test.id)
}

export function isExcluded(tags) {
  return tags.some(tag => EXCLUDED_TAGS.includes(tag))
}

export function isDirectSpecChange(file) {
  return /^tests\/e2e\/[^/]+\.test\.js$/.test(file.replace(/\\/g, '/'))
}

export function planAffected({ changedFiles, specs }) {
  const changed = [...new Set(changedFiles.map(file => file.replace(/\\/g, '/')))]
  const srcChanges = changed.filter(file => file.startsWith('src/'))
  const specChanges = new Set(changed.filter(isDirectSpecChange))
  const selected = []
  const seen = new Set()

  for (const spec of specs) {
    const file = spec.file.replace(/\\/g, '/')
    const tests = spec.tests || parseSpecTests(spec.source)
    const reasons = []
    if (specChanges.has(file)) reasons.push(file)
    for (const source of srcChanges) {
      if (specMatchesSource(file, spec.source, source)) reasons.push(source)
    }
    const affected = reasons.length > 0
    for (const test of tests) {
      if (isExcluded(test.tags)) continue
      const smoke = test.tags.includes(SMOKE_TAG)
      if (!affected && !smoke) continue
      if (seen.has(test.id)) continue
      seen.add(test.id)
      selected.push({
        file,
        id: test.id,
        title: test.title,
        tags: test.tags,
        reason: smoke && !affected ? SMOKE_TAG : reasons.join(', ')
      })
    }
  }

  selected.sort((a, b) => a.file.localeCompare(b.file) || a.id.localeCompare(b.id))
  const files = [...new Set(selected.map(test => test.file))]
  return { tests: selected, files }
}

export function buildGrep(ids) {
  return ids.map(id => `\\[${id}\\]`).join('|')
}

export function formatPlan(plan) {
  if (!plan.tests.length) return 'e2e-affected: no specs selected (smoke set is empty and nothing under src/ or tests/e2e mapped).'
  const lines = [`e2e-affected: ${plan.tests.length} test(s) in ${plan.files.length} file(s)`]
  let current = ''
  for (const test of plan.tests) {
    if (test.file !== current) {
      current = test.file
      lines.push(`  ${test.file}`)
    }
    const tags = test.tags.length ? ` ${test.tags.join(' ')}` : ''
    lines.push(`    ${test.id}${tags}  ${test.reason}`)
  }
  return lines.join('\n')
}

export function listSpecFiles(root = ROOT) {
  const dir = join(root, 'tests', 'e2e')
  const files = []
  const walk = current => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.test.js')) files.push(relative(root, full).split(sep).join('/'))
    }
  }
  walk(dir)
  return files.sort()
}

export function loadSpecs(root = ROOT, files = listSpecFiles(root)) {
  return files.map(file => {
    const source = readFileSync(join(root, file), 'utf8')
    return { file, source, tests: parseSpecTests(source) }
  })
}

function gitLines(args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || 'git failed').trim())
  }
  return result.stdout.split('\n').map(line => line.trim()).filter(Boolean)
}

export function changedFilesAgainst(base) {
  const tracked = gitLines(['diff', '--name-only', '--diff-filter=ACMR', base])
  const untracked = gitLines(['ls-files', '--others', '--exclude-standard'])
  return [...new Set([...tracked, ...untracked])].sort()
}

function parseArgs(argv) {
  const dryRun = argv.includes('--dry-run')
  const baseIndex = argv.indexOf('--base')
  const base = baseIndex >= 0 ? argv[baseIndex + 1] : 'origin/dev'
  if (!base) throw new Error('--base needs a ref, for example origin/dev')
  return { dryRun, base }
}

function main(argv) {
  const { dryRun, base } = parseArgs(argv)
  const plan = planAffected({
    changedFiles: changedFilesAgainst(base),
    specs: loadSpecs()
  })
  console.log(formatPlan(plan))
  if (dryRun || !plan.tests.length) return 0
  const playwright = join(ROOT, 'node_modules', '.bin', 'playwright')
  const command = existsSync(playwright) ? playwright : 'npx'
  const args = existsSync(playwright) ? ['test'] : ['playwright', 'test']
  args.push('--grep', buildGrep(plan.tests.map(test => test.id)), '--grep-invert', '@quarantine|@perf', '--pass-with-no-tests')
  const run = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit' })
  return run.status === null ? 1 : run.status
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}

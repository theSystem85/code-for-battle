// IMP-fbd82dfe16ca4d5bba7e80a01c6e1278
// A deployment is a game release only when its deployed game inputs changed.
// Compare complete trees, not a commit subject or a version bump. Unknown paths
// are conservatively treated as game/build inputs to avoid concealing changes.
import process from 'node:process'
import { execFileSync } from 'node:child_process'
const commitId = /^[a-f0-9]{7,40}$/
const metadataRoots = /^(?:TODO|docs|specs|skills|prompt-history|benchmark|tests|\.agents|\.codex|\.claude|\.github)\//
const metadataFiles = /^(?:AGENTS\.md|README(?:\.[\w-]+)?\.md|LICENSE(?:\.md)?|skills\.md|CLAUDE\.md|CONTRIBUTING\.md|\.gitattributes|\.gitignore|playwright(?:\.multiplayer)?\.config\.js)$/
const tooling = /^scripts\/(?:todo(?:[-A-Za-z0-9]*\.(?:mjs|js)|\/)|e2e[-A-Za-z0-9]*\.(?:mjs|js)|mcp(?:[-A-Za-z0-9]*\.(?:mjs|js)|\/))/
export const nonGameReleasePath = path => metadataRoots.test(path) || metadataFiles.test(path) || tooling.test(path) || path.startsWith('features/') || path.startsWith('public/docs/')
export const hasGameReleaseChange = paths => paths.some(path => !nonGameReleasePath(path))
// Some documentation is a Vite input or a public static page. Build it normally
// but do not add another game release. Notes alone are deferred to a game build.
export const nonDeployPath = path => nonGameReleasePath(path) && !path.startsWith('public/docs/') && path !== 'docs/user-documentation.html'

// null means the change cannot be classified; never silently drop unknown rows.
export function changedPaths(base, head, cwd = process.cwd()) {
  if (!commitId.test(base || '') || !commitId.test(head || '')) return null
  try {
    const git = args => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 8 * 1024 * 1024 })
    const a=git(['rev-parse','--verify',`${base}^{commit}`]).trim()
    const b=git(['rev-parse','--verify',`${head}^{commit}`]).trim()
    const diff=git(['diff','--name-only','--no-renames','-z',a,b,'--'])
    if (!diff) return []
    if (!diff.endsWith('\0')) return null
    return diff.slice(0,-1).split('\0')
  } catch { return null }
}

export function qualifyRelease(base, head, cwd, known = {}) {
  const paths=changedPaths(base,head,cwd)
  if (paths !== null) return hasGameReleaseChange(paths)
  const recorded=Object.entries(known).find(([id, prior]) =>
    commitId.test(head || '') && commitId.test(base || '') && (id.startsWith(head)||head.startsWith(id)) && (prior.startsWith(base)||base.startsWith(prior)))
  return recorded ? false : null
}

export function nonDeployRange(base,head,cwd) {
  // Match netlify's cached/current verified commits. Missing history, rollback
  // or unknown paths must build. Only skip an ancestral range with real paths.
  if (!/^[a-f0-9]{40}$/.test(base || '') || !/^[a-f0-9]{40}$/.test(head || '') || base===head) return false
  try {execFileSync('git',['merge-base','--is-ancestor',base,head],{cwd,stdio:'ignore'})} catch{return false}
  const paths=changedPaths(base,head,cwd)
  return paths!==null && paths.length>0 && paths.every(nonDeployPath)
}

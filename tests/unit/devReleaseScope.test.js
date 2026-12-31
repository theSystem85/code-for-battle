import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { changedPaths, qualifyRelease, hasGameReleaseChange, nonDeployRange } from '../../scripts/dev-release-scope.mjs'
import { buildDevHistory } from '../../scripts/dev-release-history.mjs'
import { decideNetlifyBuild } from '../../scripts/netlify-ignore.mjs'
import historicalExclusions from '../../scripts/dev-release-exclusions.json'
const release = (commit,previousCommit) => ({ commit,previousCommit,version:'0.123.1',features:[],improvements:[],bugfixes:[] })
const manifest = (commit,history,head) => ({ commit,version:'0.123.1',liveUpdate:true,releases:[],devReleaseHistory:history,devReleaseHistoryHead:head })
const gitRepo = async fn => {const dir = mkdtempSync(join(tmpdir(),'release-scope-')); const git = args => execFileSync('git',args,{ cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe'] }).trim(); try {git(['init','-q']); git(['config','user.name','Test']); git(['config','user.email','fixture@example.invalid']); const commit = (name,value) => {const file = join(dir,name); mkdirSync(dirname(file),{ recursive:true }); writeFileSync(file,value); git(['add',name]); git(['commit','-qm',name]); return git(['rev-parse','HEAD'])}; await fn(dir,commit,git)} finally {rmSync(dir,{ recursive:true,force:true })}}

describe('game-impact-only Dev releases',() => {
  it('[U08009] ignores documentation/skills/backlog/tests/benchmark and independent release notes, not runtime paths',() => {
    expect(hasGameReleaseChange(['docs/readme.md','skills/new/SKILL.md','specs/spec.md','TODO/records/0.jsonl','benchmark/run.mjs','tests/unit/sample.js','features/unreleased/improvements/doc.json','public/docs/help.html'])).toBe(false)
    for (const file of ['src/main.js','assets/a.png','public/images/a.webp','styles/perks.css','index.html','vite.config.js','netlify/functions/api.mjs','package-lock.json','unknown/runtime']) expect(hasGameReleaseChange(['docs/readme.md',file])).toBe(true)
  })
  it('[U08010] filters historical non-game releases even where only a previously verified pair is available',() => {
    const [head,base] = Object.entries(historicalExclusions)[0]
    expect(Object.keys(historicalExclusions).length).toBe(34)
    expect(qualifyRelease(base,head,'/no-such-fixture',historicalExclusions)).toBe(false)
    expect(qualifyRelease('aaaaaaaa',head,'/no-such-fixture',historicalExclusions)).toBeNull()
    const prev = manifest(head,[release(head,base),release(base,'aaaaaaa')],head)
    const h = buildDevHistory(prev,prev,[],(a,b) => qualifyRelease(a,b,'/no-such-fixture',historicalExclusions))
    expect(h.map(e => e.commit)).toEqual([base])
  })
  it('[U08011] preserves filtered history across successive docs-only builds and appends the next game release once',() => {
    const original = release('aaaaaaa','9999999'),prev = manifest('aaaaaaa',[original],'aaaaaaa')
    const qualifies = (_,head) => head !== 'bbbbbbb' && head !== 'ccccccc'
    const b = manifest('bbbbbbb',[],null),first = buildDevHistory(prev,b,[],qualifies)
    expect(first).toEqual([original]); const c = manifest('ccccccc',[],null)
    const second = buildDevHistory(manifest(b.commit,first,b.commit),c,[],qualifies); expect(second).toEqual(first)
    const d = manifest('ddddddd',[],null)
    const third = buildDevHistory(manifest(c.commit,second,c.commit),d,[],qualifies)
    expect(third.map(e => e.commit)).toEqual(['ddddddd','aaaaaaa']); expect(third[0].previousCommit).toBe('ccccccc')
    expect(buildDevHistory(manifest(d.commit,third,d.commit),d,[],qualifies)).toEqual(third)
  })
  it('[U08012] skips only proven repository-only Dev ranges; builds real assets, public manuals, rollbacks and unknowns',async() => {
    await gitRepo(async(dir,commit) => {const a = commit('src/app.js','1'); commit('docs/a.md','doc'); const c = commit('skills/tool/SKILL.md','skill'); const d = commit('public/images/a.png','asset'); const e = commit('public/docs/manual.html','manual'); const env = (base,head) => ({ CONTEXT:'branch-deploy',BRANCH:'dev',CACHED_COMMIT_REF:base,COMMIT_REF:head })
      expect(changedPaths(a,c,dir)).toEqual(['docs/a.md','skills/tool/SKILL.md']); expect(nonDeployRange(a,c,dir)).toBe(true); expect((await decideNetlifyBuild(env(a,c),dir)).build).toBe(false)
      expect((await decideNetlifyBuild(env(a,d),dir)).build).toBe(true); expect((await decideNetlifyBuild(env(d,e),dir)).build).toBe(true); expect(qualifyRelease(d,e,dir)).toBe(false)
      expect((await decideNetlifyBuild(env(c,a),dir)).build).toBe(true); expect((await decideNetlifyBuild(env('f'.repeat(40),d),dir)).build).toBe(true)
      expect(qualifyRelease(c,d,dir)).toBe(true); expect(qualifyRelease('f'.repeat(40),d,dir)).toBeNull()
    })
  })
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import config from '../../playwright.config.js'
import narration from '../../playwright.narration.config.js'

describe('e2e nightly workflow', () => {
  it('[U07479] schedules four shards on dev and keeps ci.yml off dev', () => {
    const read = name => readFileSync(resolve(process.cwd(), name), 'utf8')
    const nightly = read('.github/workflows/e2e-nightly.yml')
    const ci = read('.github/workflows/ci.yml')
    const netlify = read('netlify.toml')
    expect(nightly).toContain("cron: '0 2 * * *'")
    expect(nightly).toContain('workflow_dispatch')
    expect(nightly).toContain('shard: [1, 2, 3, 4]')
    expect(nightly).toContain('timeout-minutes: 25')
    expect(nightly).toContain('--shard=${{ matrix.shard }}/4 --grep-invert "@quarantine|@perf"')
    const browserVersion = JSON.parse(read('package-lock.json')).packages['node_modules/@playwright/test'].version
    const pinnedImage = nightly.match(/mcr\.microsoft\.com\/playwright:v([\d.]+)-noble@sha256:[a-f0-9]{64}(?=\s|$)/)
    expect(pinnedImage?.[1]).toBe(browserVersion)
    expect(nightly).not.toContain('npx playwright install')
    expect(nightly).toContain('playwright merge-reports --reporter html')
    expect(nightly).toContain('playwright merge-reports --reporter json')
    expect(nightly).toContain('Incomplete E2E report')
    expect(nightly).toContain('needs: [e2e, multiplayer]')
    expect(nightly).toContain('test:e2e:multiplayer:headless')
    expect(nightly).toMatch(/^\s*expected=5(?:\s|$)/m)
    expect(nightly).toContain('if (( count == expected )); then')
    expect(nightly).toContain("steps.coverage.outputs.count != '0'")
    expect(nightly).toMatch(/name: Reject a partial report[\s\S]*steps\.coverage\.outputs\.complete != 'true'[\s\S]*run: exit 1/)
    expect(ci).toContain('branches: [main]')
    expect(ci).not.toContain('e2e-nightly')
    expect(netlify).toContain('command = "npm ci --include=dev && npm run build"')
    expect(netlify).not.toContain('test:smoke')
  })

  it('[U07480] splits slow and flaky tests into their own projects and keeps narration at 120s', () => {
    const byName = Object.fromEntries(config.projects.map(project => [project.name, project]))
    const ciRetries = process.env.CI ? 1 : 0
    expect(byName.chromium.timeout).toBe(60000)
    expect(byName.chromium.retries).toBe(ciRetries)
    expect(String(byName.chromium.grepInvert)).toContain('@slow')
    expect(byName['chromium-slow'].timeout).toBe(120000)
    expect(String(byName['chromium-slow'].grep)).toContain('@slow')
    expect(byName['chromium-flaky'].retries).toBe(process.env.CI ? 2 : 0)
    expect(byName['chromium-flaky'].timeout).toBe(120000)
    expect(config.workers).toBe(process.env.CI ? 2 : undefined)
    expect(config.outputDir).toBe(process.env.PLAYWRIGHT_OUTPUT_DIR || 'test-results')
    expect(narration.timeout).toBe(120000)
    expect(narration.projects).toHaveLength(1)
    expect(narration.projects[0].grepInvert).toBeUndefined()
    expect(narration.workers).toBe(1)
  })
})

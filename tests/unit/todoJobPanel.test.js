import { describe, expect, it } from 'vitest'
import { createTodoPanel } from '../../src/ui/todoPanel.js'

const at = '2026-12-20T10:00:00.000Z'
const record = (suffix, status, extra = {}) => ({
  id: `FEAT-${suffix.padEnd(32, 'a')}`,
  title: `Job record ${suffix}`,
  description: `Record ${suffix}.`,
  subsystem: 'TODO Management',
  type: 'feature',
  status,
  verificationStatus: 'NOT_TESTED',
  priority: 'normal',
  complexity: null,
  acceptanceCriteria: [],
  questions: [],
  references: [],
  dependencies: [],
  implementationRefs: [],
  verificationHistory: [],
  revision: 0,
  createdAt: at,
  updatedAt: at,
  ...extra
})

const activeJob = record('1', 'IN_PROGRESS')
const blockedJob = record('2', 'BLOCKED', { updatedAt: '2026-12-24T10:00:00.000Z' })
const noJob = record('3', 'READY', { complexity: 'S', acceptanceCriteria: ['Ready criterion.'] })
const shipped = record('4', 'IMPLEMENTED', { revision: 1, verificationStatus: 'PASSED' })
const cancelled = record('5', 'CANCELLED')
const readyWithJob = record('6', 'READY', { complexity: 'S', acceptanceCriteria: ['Ready again.'] })

const feedback = {
  [activeJob.id]: {
    version: 2,
    job: {
      state: 'ACTIVE', worktree: 'agent/cfb-live-todo-jobs-1225', model: 'Qwen4 35B-A3B (Splash)',
      commit: 'f0cc367e', tests: 'Unit suites passed', remaining: 'Waiting for review.',
      openQuestions: 2, deploy: 'PENDING', spec: activeJob.updatedAt, at: '2026-12-25T12:00:00.000Z'
    }
  },
  [blockedJob.id]: {
    version: 1,
    job: { state: 'BLOCKED', spec: '2026-12-01T00:00:00.000Z', at: '2026-12-21T09:00:00.000Z' }
  },
  [shipped.id]: {
    version: 3,
    job: { state: 'COMPLETED', deploy: 'DEPLOYED', worktree: 'agent/ship', model: 'Test model',
      commit: 'abc1234', tests: 'E2E passed', spec: shipped.updatedAt, at: '2026-12-25T13:00:00.000Z' }
  },
  [readyWithJob.id]: {
    version: 1,
    job: { state: 'COMPLETED', spec: readyWithJob.updatedAt, at: '2026-12-25T11:00:00.000Z' }
  }
}

const sample = [activeJob, blockedJob, noJob, shipped, cancelled, readyWithJob]

function setupPanel() {
  const panel = document.createElement('div')
  document.body.append(panel)
  const view = createTodoPanel(panel, {
    load: async() => ({ records: sample, commit: null }),
    loadFeedback: async() => ({ records: feedback, canWrite: false }),
    revisions: null
  })
  return { panel, view }
}

const rowFor = (panel, id) => panel.querySelector(`[data-todo-id="${id}"]`)

describe('TODO panel live agent job rendering', () => {
  it('[U11110] shows active, stale, partial, verified and missing job states as inert reports', async() => {
    const { panel, view } = setupPanel()
    await view.refresh()

    view.find(activeJob.id)
    const active = rowFor(panel, activeJob.id)
    expect(active.querySelector('.todo-panel__job')).not.toBeNull()
    expect(active.querySelector('.todo-panel__job-chip--active')).not.toBeNull()
    const activeText = active.textContent
    expect(activeText).toContain('Live agent job')
    expect(activeText).toContain('Active')
    expect(activeText).toContain('Model: Qwen4 35B-A3B (Splash)')
    expect(activeText).toContain('Worktree: agent/cfb-live-todo-jobs-1225')
    expect(activeText).toContain('Commit: f0cc367e')
    expect(activeText).toContain('Tests: Unit suites passed')
    expect(activeText).toContain('Open questions: 2')
    expect(activeText).toContain('Dev deploy: Pending')
    expect(activeText).toContain('Remaining: Waiting for review.')
    expect(activeText).toContain('Reported 2026-12-25 12:00 UTC')
    expect(activeText).toContain('Agent report only; canonical status, approvals and QA are unaffected.')
    expect(activeText).not.toContain('Stale')
    expect(activeText).not.toContain('Partial')
    // The canonical summary line stays independent of the job report.
    expect(active.querySelector('.todo-panel__entry-meta').textContent).toContain('In progress')

    view.find(blockedJob.id)
    const blocked = rowFor(panel, blockedJob.id)
    expect(blocked.querySelector('.todo-panel__job-chip--blocked')).not.toBeNull()
    expect(blocked.querySelector('.todo-panel__job-chip--stale')).not.toBeNull()
    expect(blocked.querySelector('.todo-panel__job-chip--partial')).not.toBeNull()
    expect(blocked.textContent).toContain('The repository specification changed after this report.')
    // A partial report shows no invented model or worktree values.
    expect(blocked.textContent).not.toContain('Model:')
    expect(blocked.textContent).not.toContain('Worktree:')

    view.find(noJob.id)
    expect(rowFor(panel, noJob.id).querySelector('.todo-panel__job--empty')).not.toBeNull()
    expect(rowFor(panel, noJob.id).textContent).toContain('No live agent job data.')

    view.find(shipped.id)
    const shippedRow = rowFor(panel, shipped.id)
    expect(shippedRow.querySelector('.todo-panel__job-chip--verified')).not.toBeNull()
    expect(shippedRow.querySelector('.todo-panel__job-chip--deploy')).not.toBeNull()
    expect(shippedRow.textContent).toContain('Completed (report)')
    expect(shippedRow.textContent).toContain('Dev deploy: Deployed')
    expect(shippedRow.textContent).toContain('Verified')

    // Cancelled records without job data stay free of the job section.
    view.find(cancelled.id)
    expect(rowFor(panel, cancelled.id).querySelector('.todo-panel__job')).toBeNull()
    panel.remove()
  })

  it('[U11111] never lets job reports approve, count or complete canonical items', async() => {
    const { panel, view } = setupPanel()
    await view.refresh()

    // Overview counters follow the canonical records only.
    const overview = [...panel.querySelectorAll('.todo-panel__overview span')].map(node => node.textContent)
    expect(overview).toContain('Not implemented 4')
    expect(overview).toContain('In progress 1')
    expect(overview).toContain('Ready 0') // approval counts require explicit player approval, never job data

    view.find(activeJob.id)
    // The implementation prompt stays canonical and is not built from job data.
    const copy = rowFor(panel, activeJob.id).querySelector('.todo-panel__copy')
    expect(copy.getAttribute('aria-label')).toBe(`Copy implementation prompt for ${activeJob.id}`)

    // A COMPLETED job report on an approvable record changes nothing about approval.
    view.find(readyWithJob.id)
    const row = rowFor(panel, readyWithJob.id)
    expect(row.querySelector('.todo-panel__entry-meta').textContent).toContain('Enough detail')
    expect(row.textContent).not.toContain('Approved for implementation')
    const approve = [...row.querySelectorAll('button')].find(button => button.textContent === 'Mark ready for implementation')
    expect(approve).toBeDefined()
    expect(approve.disabled).toBe(true) // read-only device; job data never enables or grants approval
    panel.remove()
  })
})

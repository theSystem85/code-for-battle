import { describe, expect, it } from 'vitest'
import { createTodoPanel } from '../../src/ui/todoPanel.js'
import { filterTodos, isNotImplemented, VIEWS } from '../../src/todo/views.js'

const at = '2024-11-27T13:00:00.000Z'
const record = (suffix, status, extra = {}) => ({
  id: `BUG-${suffix.padEnd(32, 'a')}`,
  title: extra.title ?? status,
  description: extra.title ?? status,
  subsystem: 'Tooling and CI',
  type: extra.type ?? 'bug',
  status,
  verificationStatus: extra.verificationStatus ?? 'NOT_TESTED',
  priority: 'normal',
  acceptanceCriteria: [],
  questions: [],
  createdAt: at,
  updatedAt: at
})

const sample = [
  record('1', 'NEEDS_CLARIFICATION', { title: 'Needs a rule' }),
  record('2', 'READY', { title: 'Ready to build' }),
  record('3', 'IN_PROGRESS', { title: 'Being built' }),
  record('4', 'PARTIALLY_IMPLEMENTED', { title: 'Only the first half' }),
  record('5', 'BLOCKED', { title: 'Waiting on a dependency' }),
  record('6', 'IMPLEMENTED', { title: 'Shipped', verificationStatus: 'PASSED' }),
  record('7', 'IMPLEMENTED', { title: 'Awaiting playtest', verificationStatus: 'NOT_TESTED' }),
  record('8', 'IMPLEMENTED', { title: 'Failed playtest', verificationStatus: 'FAILED' }),
  record('9', 'CANCELLED', { title: 'Dropped' })
]

describe('not implemented TODO filter', () => {
  it('[U07463] keeps unfinished work and drops finished or cancelled items', () => {
    for (const status of ['NEEDS_CLARIFICATION', 'READY', 'IN_PROGRESS', 'PARTIALLY_IMPLEMENTED', 'BLOCKED']) {
      expect(isNotImplemented(record(status, status))).toBe(true)
    }
    expect(isNotImplemented(record('done', 'IMPLEMENTED'))).toBe(false)
    expect(isNotImplemented(record('drop', 'CANCELLED'))).toBe(false)
    expect(VIEWS['Not implemented']).toBe(isNotImplemented)
    expect(VIEWS.Outstanding).toBe(isNotImplemented)

    const titles = filterTodos(sample, {
      view: 'Not implemented', search: '', type: '', status: '', verification: '', subsystem: '', order: 'created'
    }, null).map(item => item.title)
    expect(titles).toEqual([
      'Needs a rule',
      'Ready to build',
      'Being built',
      'Only the first half',
      'Waiting on a dependency'
    ])
    expect(filterTodos(sample, {
      view: 'Not implemented', search: 'first', type: 'bug', status: '', verification: '', subsystem: '', order: 'priority'
    }, null).map(item => item.title)).toEqual(['Only the first half'])
  })

  it('[U07464] selects the view in the TODO tab and keeps it across a refresh', async() => {
    const panel = document.createElement('div')
    document.body.append(panel)
    const snapshots = [{ records: sample }, { records: sample.map(item => ({ ...item })) }]
    const view = createTodoPanel(panel, { load: async() => snapshots.shift() })
    await view.refresh()

    const viewLabel = [...panel.querySelectorAll('.todo-panel__filters label')]
      .find(label => label.childNodes[0].textContent === 'View')
    const select = viewLabel.querySelector('select')
    expect([...select.options].map(option => option.value)).toContain('Not implemented')
    expect(select.hasAttribute('title')).toBe(false)
    expect([...select.options].some(option => option.hasAttribute('title'))).toBe(false)
    expect(panel.querySelector('[title]')).toBeNull()

    select.value = 'Not implemented'
    select.dispatchEvent(new Event('change'))
    expect([...panel.querySelectorAll('article strong')].map(node => node.textContent)).toEqual([
      'Needs a rule',
      'Ready to build',
      'Being built',
      'Only the first half',
      'Waiting on a dependency'
    ])

    await view.refresh()
    expect(select.value).toBe('Not implemented')
    expect(panel.querySelectorAll('article')).toHaveLength(5)
    expect([...panel.querySelectorAll('article strong')].map(node => node.textContent)).not.toContain('Shipped')
    panel.remove()
  })
})

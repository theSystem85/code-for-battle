import { describe, expect, it, vi } from 'vitest'
import { createTodoPanel } from '../../src/ui/todoPanel.js'
import {
  filterTodos, isNotImplemented, loadPersistedTodoView, migrateTodoView, TODO_PANEL_VIEW_STORAGE_KEY, VIEWS
} from '../../src/todo/views.js'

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
    expect(VIEWS).not.toHaveProperty('Outstanding')

    const filter = {
      view: 'Not implemented', search: '', type: '', status: '', verification: '', subsystem: '', order: 'created'
    }
    const titles = filterTodos(sample, filter, null).map(item => item.title)
    expect(titles).toEqual([
      'Needs a rule',
      'Ready to build',
      'Being built',
      'Only the first half',
      'Waiting on a dependency'
    ])
    expect(filterTodos(sample, { ...filter, search: 'first', order: 'priority' }, null).map(item => item.title))
      .toEqual(['Only the first half'])
    expect(filterTodos(sample, { ...filter, view: 'Outstanding' }, null).map(item => item.title)).toEqual(titles)
  })

  it('[U07507] migrates a persisted Outstanding view choice to Not implemented', () => {
    expect(migrateTodoView('Outstanding')).toBe('Not implemented')
    expect(migrateTodoView('Not implemented')).toBe('Not implemented')
    expect(migrateTodoView('Awaiting QA')).toBe('Awaiting QA')
    expect(migrateTodoView('Removed view')).toBe('Not implemented')

    const storage = {
      getItem: vi.fn(() => 'Outstanding'),
      setItem: vi.fn()
    }
    expect(loadPersistedTodoView(storage)).toBe('Not implemented')
    expect(storage.setItem).toHaveBeenCalledWith(TODO_PANEL_VIEW_STORAGE_KEY, 'Not implemented')
  })

  it('[U07464] selects the view in the TODO tab and keeps it across a refresh', async() => {
    sessionStorage.removeItem(TODO_PANEL_VIEW_STORAGE_KEY)
    const panel = document.createElement('div')
    document.body.append(panel)
    const snapshots = [{ records: sample }, { records: sample.map(item => ({ ...item })) }]
    const view = createTodoPanel(panel, { load: async() => snapshots.shift() })
    await view.refresh()

    const viewLabel = [...panel.querySelectorAll('.todo-panel__filters label')]
      .find(label => label.childNodes[0].textContent === 'View')
    const select = viewLabel.querySelector('select')
    const optionValues = [...select.options].map(option => option.value)
    expect(optionValues).toContain('Not implemented')
    expect(optionValues).not.toContain('Outstanding')
    expect(optionValues.filter(value => value === 'Not implemented')).toHaveLength(1)
    expect(select.hasAttribute('title')).toBe(false)
    expect([...select.options].some(option => option.hasAttribute('title'))).toBe(false)
    expect(panel.querySelector('[title]')).toBeNull()

    expect(select.value).toBe('Not implemented')
    expect([...panel.querySelectorAll('.todo-panel__overview span')].map(node => node.textContent))
      .toContain('Not implemented 5')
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

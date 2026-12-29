import { gameState } from '../gameState.js'
import { currentModelUsageStatistics, recentModelUsageStatistics, formatTokenUsageRow } from '../ai/modelUsageStatistics.js'

export function initModelUsageStatisticsPanel() {
  const section = document.getElementById('modelUsageStatisticsSection')
  const container = document.getElementById('modelUsageStatisticsRows')
  if (!section || !container || section.dataset.initialized) return
  section.dataset.initialized = 'true'
  const render = () => {
    if (!section.open) return
    const active = currentModelUsageStatistics(gameState)
    const previous = recentModelUsageStatistics().filter(entry => entry.id !== active?.id)
    container.replaceChildren()
    const append = (label, record) => {
      const row = document.createElement('div')
      row.className = 'config-modal__note'
      const heading = document.createElement('strong')
      heading.textContent = label
      row.append(heading)
      for (const [owner, counts] of Object.entries(record?.byPlayer || {})) {
        const line = document.createElement('div')
        line.textContent = formatTokenUsageRow(owner, counts)
        row.append(line)
      }
      if (!record || !Object.keys(record.byPlayer).length) {
        const line = document.createElement('div')
        line.textContent = 'No reported model requests in this session.'
        row.append(line)
      }
      container.append(row)
    }
    append('Current session', active)
    for (const entry of previous) append(new Date(entry.startedAt).toLocaleString(), entry)
  }
  section.addEventListener('toggle', render)
  document.addEventListener('modelUsageStatisticsChanged', render)
  document.getElementById('modelUsageStatisticsRefresh')?.addEventListener('click', render)
  render()
}

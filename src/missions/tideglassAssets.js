import { decodeMission } from './decodeMission.js'

const files = import.meta.glob('./tideglass-*.cfbz', { eager: true, query: '?url&inline', import: 'default' })

export function readChapter(id) {
  const mission = decodeMission(files[`./${id}.cfbz`])
  if (mission.id !== id) throw new Error('Campaign file mismatch')
  return mission
}

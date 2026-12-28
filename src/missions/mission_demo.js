import asset from './mission_demo.cfbz?url&inline'
import { decodeMission } from './decodeMission.js'

export const demoSave = decodeMission(asset)

import asset from './mission_full_base_test.cfbz?url&inline'
import { decodeMission } from './decodeMission.js'

export const fullBaseTest = decodeMission(asset)

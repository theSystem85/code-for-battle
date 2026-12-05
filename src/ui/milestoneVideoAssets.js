// BUG-011e3f5970464f37a9a2c5864ffae348
// Milestone pictures live at /video/<name>.mp4 (site root). A root-absolute
// URL stays valid when the document URL is not "/".
//
// PENDING_MILESTONE_VIDEOS are named in docs/milestone-videos-todo.md and are
// intentionally not generated yet. The loader must not request them: a 404
// would show up in the browser console even when playback is caught.

export const PENDING_MILESTONE_VIDEOS = Object.freeze([
  'first_unit',
  'rocket_tank_unlocked',
  'tanker_truck_unlocked',
  'first_harvester',
  'first_recovery_tank',
  'first_tanker_truck',
  'first_ambulance',
  'first_ammunition_truck',
  'first_light_tank',
  'first_tank_v2',
  'first_tank_v3',
  'first_aircraft_carrier',
  'first_hovercraft',
  'first_vehicle_ferry',
  'first_supply_ship',
  'first_naval_mine_layer',
  'first_power_plant',
  'first_hospital',
  'first_gas_station',
  'first_vehicle_workshop',
  'first_ammunition_factory',
  'first_rocket_turret',
  'first_artillery_turret',
  'first_automation',
  'enemy_squad_assault'
])

export function milestoneVideoBase(filename) {
  return String(filename || '').replace(/\.mp4$/i, '')
}

export function milestoneVideoPublicPath(filename) {
  return `/video/${milestoneVideoBase(filename)}.mp4`
}

export function milestoneAudioPublicPath(filename) {
  const base = String(filename || '').replace(/\.mp3$/i, '')
  return `/video/${base}.mp3`
}

export function milestoneVideoIsPending(filename) {
  return PENDING_MILESTONE_VIDEOS.indexOf(milestoneVideoBase(filename)) !== -1
}

// 200/206 means the file was served. A following media error is an unsupported
// codec (HEVC in some headless browsers), not a missing asset.
export function milestoneMediaFailureIsUnsupported(responseStatus) {
  return responseStatus === 200 || responseStatus === 206
}

// Headless Chrome aborts an HEVC clip before the 206 lands in resource timing.
// The demuxer message is a codec failure. A missing file reports a format or
// network error instead, so that case stays a console error.
export function milestoneMediaErrorIsUnsupported(mediaError) {
  const message = typeof mediaError?.message === 'string' ? mediaError.message : ''
  return message.includes('NO_SUPPORTED_STREAMS')
}

function sameMediaUrl(entryName, src) {
  if (!entryName || !src || entryName === src) return entryName === src
  try {
    const base = 'http://localhost'
    return new URL(entryName, base).pathname === new URL(src, base).pathname
  } catch {
    return false
  }
}

export function milestoneResponseStatus(src, entries) {
  if (!src) return 0
  const list = Array.isArray(entries) ? entries : []
  let fallback = 0
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const entry = list[index]
    if (!sameMediaUrl(entry?.name, src)) continue
    const status = entry.responseStatus
    if (typeof status !== 'number' || status === 0) continue
    if (status === 200 || status === 206) return status
    if (!fallback) fallback = status
  }
  return fallback
}

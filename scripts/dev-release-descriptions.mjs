// BUG-86200b4f9e4c4f5580fc3aa612fa2d94 — verified deployment-commit summaries for the previously empty Dev history
// entries from December 2026. These are descriptions of the published commit,
// not invented categorized release-note deltas or changes to released files.
export const historicalDeploymentDescriptions = Object.freeze({
  f0cc367e: 'Oil tracks follow the observed vehicle direction, and decorative flames render continuously above the dark oil.',
  '28ad840c': 'Made the civilian launch artwork study available through the public static preview path.',
  '89e7a8f4': 'Published an initial separate civilian launch and return artwork study; not an in-game animation.',
  e0845de9: 'Rendered the selected flexible tow strap artwork between vehicles; towing behavior was unchanged.',
  '123adb0f': 'Published three standalone recessed-terrain artwork comparisons; no terrain simulation change.',
  '5cbaf5f0': 'Published tow-strap appearance alternatives for visual comparison and selection.',
  ce857bf0: 'Prepared an isolated ordinary supply-ship delivery spacing planner; production integration remained open.',
  '392209f8': 'Compared civilian launch-base artwork and factory proportions at matched map scale.',
  c6195af7: 'Prepared independent civilian orbital volume-pricing rules; not yet connected to game construction.',
  c2e20e90: 'Prepared a generic cached decorative sprite orientation helper.',
  '0c451835': 'Documented the generic own-occupancy regression requirement for large unit footprints.',
  '80e85990': 'Added a text notice for an existing oil leak on supported ordinary service vehicles.',
  e54c0eaf: 'Prepared four original civilian orbital construction-button images; no satellite functionality added.',
  c0e65846: 'Aligned the medical rescue helicopter with the Hospital roof landing point.',
  '771cc379': 'Added a standalone decorative ripple rendering helper and pond preview.',
  '2405e3ff': 'Added a local match summary for the player’s own economy and service activity.',
  '386af671': 'Documented agent timing rules and published benchmark and trademark research.',
  f2ac8320: 'Added owner-consented local civilian building blueprint planning.',
  a29c47ca: 'Exposed own repair lifecycle information and valid ordinary placement options in the supervised interface.',
  '8b6add0a': 'Added compact own notifications and validated ordinary economy commands in the supervised interface.',
  '4acb3c9d': 'Prepared compatible multiplayer update presentation foundations; hosted activation remained gated.',
  b714a25a: 'Prepared secure saved-match resume support; hosted activation remained gated.',
  '8b74bc30': 'Clarified the license scope for ElevenLabs music assets.',
  '9ae4e86f': 'Added a shared development QA save for the fire-service cursor.',
  '79c6835d': 'Refined experimental near-vertical artwork framing guidance for air and water sprites.',
  ac7426ec: 'Added local image benchmark guidance and supervised UI playtest guidance.',
  '311aa3b0': 'The deployment commit polished quadcopter cursor feedback and airborne spacing; earlier delta details are unavailable.'
})

const categories = ['features', 'improvements', 'bugfixes']
const nonempty = value => typeof value === 'string' && value.trim().length > 0

export function fillMissingDeploymentDescriptions(history, lookup = () => null) {
  return history.map(entry => {
    // Preserve categorized notes and their indices, but never let a blank or
    // malformed description create an empty rendered row.
    let changed = false
    const clean = { ...entry }
    const todoIds = {}
    for (const category of categories) {
      const notes = entry[category] || []
      const valid = []
      const ids = {}
      for (const [index, note] of notes.entries()) {
        if (!nonempty(note)) { changed = true; continue }
        if (entry.todoIds?.[category]?.[index]?.length) ids[valid.length] = entry.todoIds[category][index]
        valid.push(note)
      }
      clean[category] = valid
      if (Object.keys(ids).length) todoIds[category] = ids
    }
    if (changed) clean.todoIds = todoIds
    if (categories.some(category => clean[category].length)) return changed ? clean : entry
    const known = typeof entry.commit === 'string' && historicalDeploymentDescriptions[entry.commit.slice(0, 8)]
    const subject = nonempty(entry.description) ? entry.description.trim() : known || lookup(entry.commit)
    const description = nonempty(subject) ? subject.trim() : 'This Dev deployment has no recorded categorized change details.'
    return { ...clean, description }
  })
}

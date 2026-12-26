// Pure fictional civilian volume-pricing policy. No runtime registry, balance,
// capacity, production, save-game, or control-system integration.
export const CIVILIAN_VOLUME_PRICING = Object.freeze({ initial: 2000, multiplier: 0.8, minimum: 500 })
const CATEGORIES = Object.freeze(['solar', 'compute', 'broadband'])

export function createCivilianVolumeCounts() {
  return Object.freeze({ solar: 0, compute: 0, broadband: 0 })
}

function assertCategory(category) {
  if (!CATEGORIES.includes(category)) throw new RangeError('Unsupported civilian pricing category')
}

function assertCounts(counts) {
  if (!counts || !CATEGORIES.every(category => Object.hasOwn(counts, category) &&
    Number.isSafeInteger(counts[category]) && counts[category] >= 0)) throw new TypeError('Expected independent nonnegative civilian purchase counts')
}

/** Quote whole fictional game currency from the category's prior count. */
export function quoteCivilianVolumePrice(category, counts) {
  assertCategory(category)
  assertCounts(counts)
  const { initial, multiplier, minimum } = CIVILIAN_VOLUME_PRICING
  // Apply the multiplicative discount to the original unrounded value, then
  // round to whole currency and clamp. Do not compound rounded prices.
  return Math.max(minimum, Math.round(initial * multiplier ** counts[category]))
}

/** Return a new count snapshot AFTER a caller has confirmed one purchase. */
export function recordCivilianVolumePurchase(category, counts) {
  assertCategory(category)
  assertCounts(counts)
  if (counts[category] === Number.MAX_SAFE_INTEGER) throw new RangeError('Civilian purchase count limit reached')
  return Object.freeze(Object.fromEntries(CATEGORIES.map(key => [key, counts[key] + (category === key ? 1 : 0)])))
}

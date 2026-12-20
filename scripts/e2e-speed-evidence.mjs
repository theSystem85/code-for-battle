function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
  return value
}

const exact = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
const stateObject = value => Boolean(value && !Array.isArray(value) && typeof value === 'object' && Object.keys(value).length)

export function validSpeedEvidence(recorded, contract, mode) {
  return Boolean(recorded?.schema === 1 && recorded.contract === contract && recorded.mode === mode &&
    Number.isFinite(recorded.elapsedMs) && recorded.elapsedMs > 0 && Number.isInteger(recorded.completedTicks) && recorded.completedTicks > 0 &&
    Number.isFinite(recorded.maximum) && recorded.maximum > 1 &&
    recorded.speed === (mode === 'normal' ? 1 : recorded.maximum) &&
    stateObject(recorded.initial) && stateObject(recorded.terminal) && !exact(recorded.initial, recorded.terminal))
}

export function classifySpeedEvidence(contract, sample) {
  if (!Array.isArray(sample) || sample.length !== 3 ||
      sample.some((recorded, index) => !validSpeedEvidence(recorded, contract, index === 2 ? 'maximum' : 'normal'))) {
    return 'unverified-case-or-evidence-failed'
  }
  const [normal, control, maximum] = sample
  const equivalent = (a, b) => a.maximum === b.maximum && a.completedTicks === b.completedTicks &&
    exact(a.initial, b.initial) && exact(a.terminal, b.terminal)
  if (!equivalent(normal, control)) return 'unverified-nondeterministic-control'
  if (!equivalent(normal, maximum)) return 'not-equivalent'
  return maximum.elapsedMs < Math.min(normal.elapsedMs, control.elapsedMs)
    ? 'equivalent-faster-review-required'
    : 'equivalent-not-faster'
}

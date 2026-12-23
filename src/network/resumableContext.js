// Public proof only; this deliberately has no credential or browser identity.
let hostProof = null
export function setResumableHostProof(proof) { hostProof = proof ? Object.freeze({ ...proof }) : null }
export function getResumableHostProof() { return hostProof }

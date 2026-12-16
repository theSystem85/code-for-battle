// Offline atlas geometry. Endpoint perturbations must vanish so successive
// straight macro strips meet with identical wall depth and lighting.
export function cliffMacroProfile(mask, u, variant) {
  const envelope = Math.sin(Math.PI * u) ** 2
  const directionalDepth = mask === 3 ? 45 : mask === 12 ? 21 : 29
  return {
    wave: envelope * (Math.sin(u * Math.PI * (2.4 + variant * .13) + variant) * 5 + Math.sin(u * 31 + variant * 2) * 3),
    roughness: envelope * (Math.sin(u * 47 + variant * 1.7) * 1.5 + Math.sin(u * 19)),
    wallDepth: directionalDepth + envelope * (Math.sin(u * 13 + variant) * 3 + Math.sin(u * 29 + variant * 3) * 2),
    strataPhase: envelope * Math.sin(u * 8 + variant) * .17
  }
}

// Fixed private-object manifest. No public raw files or arbitrary storage keys.
export const LICENSED_MEDIA_STORE = 'cfb-dev-licensed-media-v1'
export const LICENSED_MEDIA_REGION = 'us-east-2'
export const LICENSED_DEV_MEDIA = Object.freeze({
  'music09.mp3': Object.freeze({ bytes: 4001456, sha256: 'e2f1763324c10cd6bf5ce3946c566aea9ff66c814bada1194615d2bf3b3d5ef3' }),
  'music10.mp3': Object.freeze({ bytes: 4001459, sha256: '3c9cd43ffc396d2e6c203c626fbb56f36196dd11df570373cd813c344e4d353f' }),
  'music11.mp3': Object.freeze({ bytes: 4001462, sha256: 'e97a0a1ef7c3b511c14419ae5b139e454294ff7f6d9ecb18f9a35d0b7681da5b' }),
  'music12.mp3': Object.freeze({ bytes: 4001459, sha256: '81a40e0a43c672eab065b10198104fed02786e9c4053ca86ded060812c3c0d51' }),
  'music13.mp3': Object.freeze({ bytes: 4001461, sha256: '12167322ee64c84265fb60f9122d64961c93e9b2598b0b3ac812daa77946a05d' }),
  'music14.mp3': Object.freeze({ bytes: 4001459, sha256: 'b7d83aed0d78887fa6d7747ba1641868100e9a3fb9ef22401f1add1065f3a70b' })
})
export const LICENSED_MEDIA_HOST = 'dev--code-for-battle.netlify.app'
export const LICENSED_MEDIA_ENDPOINT = '/.netlify/functions/dev-licensed-media'
export function isLicensedMediaBuild(env = {}) {
  // Explicit activation after all private objects have been seeded and verified.
  return env.CONTEXT === 'branch-deploy' && env.BRANCH === 'dev' && env.CFB_DEV_LICENSED_MEDIA_READY === '1'
}
export const LICENSED_DEV_MEDIA_ENABLED = typeof __CFB_DEV_LICENSED_MEDIA__ !== 'undefined' && __CFB_DEV_LICENSED_MEDIA__ === true
export function getLicensedDevTracks(enabled = LICENSED_DEV_MEDIA_ENABLED) {
  return enabled ? Object.freeze(Object.keys(LICENSED_DEV_MEDIA)) : Object.freeze([])
}
export const LICENSED_DEV_TRACKS = getLicensedDevTracks()
export function licensedMediaObjectKey(name, manifest = { ...LICENSED_DEV_MEDIA, ...LICENSED_PERK_MEDIA }) {
  const asset = Object.hasOwn(manifest, name) ? manifest[name] : null
  return asset ? `media-v1/${asset.sha256}/${name}` : null
}

export function resolveMusicPlaybackPath(file, enabled = LICENSED_DEV_MEDIA_ENABLED) {
  if (enabled && Object.hasOwn(LICENSED_DEV_MEDIA, file)) return `${LICENSED_MEDIA_ENDPOINT}?asset=${encodeURIComponent(file)}`
  return `sound/music/${file}`
}
export function resolveCataloguePlaybackPath(file, enabled = LICENSED_DEV_MEDIA_ENABLED) {
  const prefix = 'sound/music/'
  if (enabled && typeof file === 'string' && file.startsWith(prefix)) return resolveMusicPlaybackPath(file.slice(prefix.length), enabled)
  return file
}

// Separate readiness prevents music-only Dev deployments from requesting unseeded SFX.
export const LICENSED_PERK_MEDIA = Object.freeze({
  'perkResearchLoop.wav': Object.freeze({ bytes: 529278, sha256: '1c6d2bb3799bd46cec78f6e1490a14adc202fe2dce3654e906c22de8606dd74c' }),
  'perkResearchComplete.wav': Object.freeze({ bytes: 141198, sha256: '7149e08639f7543377b6133f8784ab171bf84fdf64eb70538c4fb7d621062b27' })
})
export function isLicensedPerkBuild(env = {}) {
  return isLicensedMediaBuild(env) && env.CFB_DEV_LICENSED_PERK_READY === '1'
}
const licensedPerkEnabled = typeof __CFB_DEV_LICENSED_PERK__ !== 'undefined' && __CFB_DEV_LICENSED_PERK__ === true

// The local PCM files remain a fallback on builds without authorized media.
export function resolvePerkCuePath(name, preferLocal = false, enabled = licensedPerkEnabled) {
  if (!['perkResearchLoop.wav', 'perkResearchComplete.wav'].includes(name)) return null
  return !preferLocal && enabled && Object.hasOwn(LICENSED_PERK_MEDIA, name)
    ? `${LICENSED_MEDIA_ENDPOINT}?asset=${encodeURIComponent(name)}`
    : `sound/${name}`
}
export function hasLicensedPerkCue(name) {
  return resolvePerkCuePath(name)?.startsWith(LICENSED_MEDIA_ENDPOINT) === true
}

import { TILE_SIZE } from '../config.js'

// IMP-04f1d4e991c04ec08229cd048ac9665e
// Water never reads atlas pixels. Decode the two shared cross sections in
// its UV slot at vertices, then interpolate channel coordinates across bends.
export const RIVER_VERTEX_GLSL = `
  vRiver = vec4(0.0);
  if (aTextureType > 1.5 && aUVRect.x != 0.0) {
    bool across = aUVRect.x > 0.0;
    vec2 channel = (across ? vWorldPos : vWorldPos.yx) / float(${TILE_SIZE});
    float u = across ? aPosition.x : aPosition.y;
    float center = mix(abs(aUVRect.x), abs(aUVRect.y), u);
    float radius = mix(floor(aUVRect.z), floor(aUVRect.w), u) * 0.25;
    float mouth = mix(fract(aUVRect.z), fract(aUVRect.w), u) * 2.0;
    vRiver = vec4(channel.x, channel.y - center, radius, mouth);
    vUV = aPosition;
  }
`
export const RIVER_VERTEX_WGSL = `
  output.river = vec4f(0.0);
  if (input.textureType > 1.5 && input.uvRect.x != 0.0) {
    let across = input.uvRect.x > 0.0;
    let channel = select(output.worldPos.yx, output.worldPos, across) / f32(${TILE_SIZE});
    let u = select(input.position.y, input.position.x, across);
    let center = mix(abs(input.uvRect.x), abs(input.uvRect.y), u);
    let radius = mix(floor(input.uvRect.z), floor(input.uvRect.w), u) * 0.25;
    let mouth = mix(fract(input.uvRect.z), fract(input.uvRect.w), u) * 2.0;
    output.river = vec4f(channel.x, channel.y - center, radius, mouth);
    output.uv = input.position;
  }
`

// Two bounded, downstream travelling wave trains. Damp the underlying
// wind waves at banks. Never multiply time by a varying speed: that would
// stretch the phase apart across neighboring pixels as a match progresses.
function currentShader(wgsl) {
  const scalar = wgsl ? 'let' : 'float'
  const rgb = wgsl ? 'vec3f' : 'vec3'
  return `
${wgsl
    ? 'fn riverWater(base: vec3f, r: vec4f, depth: f32, time: f32, strength: f32) -> vec3f'
    : 'vec3 riverWater(vec3 base, vec4 r, float depth, float time, float strength)'} {
  if (r.w <= 0.0 || abs(r.y) >= r.z + 0.5) { return base; }
  ${scalar} bank = r.z - abs(r.y);
  ${scalar} blend = smoothstep(-0.5, 0.5, bank) * r.w * (1.0 - smoothstep(r.z, r.z + 2.0, depth));
  ${scalar} speed = smoothstep(0.0, 0.85, min(bank / r.z, depth));
  ${scalar} t = time * 0.001;
  ${scalar} bend = 1.3 * sin(r.y * 3.2 + r.x * 0.8) - r.y * r.y * 0.65;
  ${scalar} fast = sin(r.x * 8.0 + bend - t * 3.6);
  ${scalar} slow = sin(r.x * 11.0 + bend * 1.6 - t * 1.9);
  ${scalar} wave = mix(slow, fast, speed);
  ${scalar} glint = smoothstep(0.55, 1.0, wave) * (0.5 + 0.5 * slow);
  ${scalar} light = (wave * 0.045 + glint * 0.16) * (0.18 + 0.82 * speed);
  return mix(base, mix(base, ${rgb}(0.08, 0.29, 0.35), 0.72) +
    ${rgb}(0.76, 0.95, 1.0) * light, blend * min(strength, 1.0));
}
`
}
export const RIVER_GLSL = currentShader(false)
export const RIVER_WGSL = currentShader(true)

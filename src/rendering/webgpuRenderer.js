import { RIVER_VERTEX_WGSL, RIVER_WGSL } from './riverShader.js'
import { withTimeout
} from '../utils/assetLoading.js'
import {
  TILE_SIZE,
  USE_OCEAN_WATER_RENDERING,
  WATER_EFFECT_SATURATION,
  WATER_EFFECT_TONE,
  COASTAL_SHALLOWS_ENABLED,
  COASTAL_SHALLOWS_LENGTH,
  WATER_WAVE_DIRECTION,
  WATER_EFFECT_SPEED,
  WATER_EFFECT_STRENGTH,
  WATER_EFFECT_ZOOM,
  setRendererBackendFailureSummary
} from '../config.js'
import { PROFILER_SPAN_IDS
} from '../performance/profilerIds.js'
import { RENDER_COUNTER_IDS
} from '../performance/renderDiagnostics.js'
import {
  GameWebGLRenderer,
  WATER_INSTANCE_FLOATS,
  WATER_INSTANCE_STRIDE
} from './webglRenderer.js'
import { estimateTextureBytes, GpuMemoryTracker
} from './gpuMemory.js'
import { summarizeWebGPUFailure
} from './rendererBackendSelection.js'
import { bootMark
} from '../ui/bootTiming.js'
import { OCEAN_WATER_WGSL
} from './oceanWaterShader.js'
import { hasHardwareGpuInfo, LEGACY_WATER_WGSL
} from './waterRenderingMode.js'
import { finishBootGpu, reportBootGpuSteps
} from '../ui/bootProgress.js'
import { getCanvasPixelRatio
} from './renderingUtils.js'

const BUFFER_USAGE = { COPY_DST: 8, VERTEX: 32, UNIFORM: 64 }
const QUERY_BUFFER_USAGE = { MAP_READ: 1, COPY_SRC: 4, COPY_DST: 8, QUERY_RESOLVE: 512 }
const TEXTURE_USAGE = { COPY_DST: 0x02, TEXTURE_BINDING: 0x04, RENDER_ATTACHMENT: 0x10 }

// writeTexture requires bytesPerRow to be a multiple of 256. A 1×1 texel only
// needs 4 bytes of payload, so the upload buffer is padded to that stride.
const PLACEHOLDER_ATLAS_BYTES = new Uint8Array(256)

// copyExternalImageToTexture rejects a destination that lacks COPY_DST and
// RENDER_ATTACHMENT. The terrain shader also samples the atlas, so it needs
// TEXTURE_BINDING. These are the only textures this renderer creates.
export const WEBGPU_ATLAS_TEXTURE_USAGE =
  TEXTURE_USAGE.COPY_DST | TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.RENDER_ATTACHMENT

export const WEBGPU_TERRAIN_SHADER = `
struct Uniforms {
  resolution: vec2f,
  scroll: vec2f,
  tile: vec2f,
  time: f32,
  zoom: f32,
  tone: f32,
  saturation: f32,
  oceanWater: f32,
  strength: f32,
  waterControls: vec4f,
}
@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var atlasSampler: sampler;
@group(0) @binding(2) var atlas: texture_2d<f32>;
@group(0) @binding(3) var secondaryAtlas: texture_2d<f32>;

struct VertexInput {
  @location(0) position: vec2f,
  @location(1) translation: vec2f,
  @location(2) uvRect: vec4f,
  @location(3) color: vec4f,
  @location(4) textureType: f32,
  @location(5) waterEdges: vec4f,
  @location(6) clipOrientation: f32,
  @location(7) textureSource: f32,
}
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
  @location(2) textureType: f32,
  @location(3) localPos: vec2f,
  @location(4) worldPos: vec2f,
  @location(5) waterEdges: vec4f,
  @location(6) clipOrientation: f32,
  @location(7) textureSource: f32,
  @location(8) river: vec4f,
}
@vertex fn vertexMain(input: VertexInput) -> VertexOutput {
  var output: VertexOutput;
  let worldPos = input.translation * uniforms.tile.y - uniforms.scroll + input.position * uniforms.tile.x;
  let clip = worldPos / uniforms.resolution * 2.0 - 1.0;
  output.position = vec4f(clip * vec2f(1.0, -1.0), 0.0, 1.0);
  output.uv = mix(input.uvRect.xy, input.uvRect.zw, input.position);
  output.color = input.color;
  output.textureType = input.textureType;
  output.localPos = input.position;
  output.worldPos = (input.translation * uniforms.tile.y + input.position * uniforms.tile.x) * (f32(${TILE_SIZE}) / uniforms.tile.y);
  ${RIVER_VERTEX_WGSL}
  output.waterEdges = input.waterEdges;
  output.clipOrientation = input.clipOrientation;
  output.textureSource = input.textureSource;
  return output;
}
${OCEAN_WATER_WGSL}
${RIVER_WGSL}
${LEGACY_WATER_WGSL}

fn applySaturation(color: vec3f, saturation: f32) -> vec3f {
  let luma = dot(color, vec3f(0.2126, 0.7152, 0.0722));
  return mix(vec3f(luma), color, max(saturation, 0.0));
}
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  // textureSample is legal only in uniform control flow. Sample both atlases
  // before any per-fragment branch or discard, then select the color.
  let primarySample = textureSample(atlas, atlasSampler, input.uv);
  let secondarySample = textureSample(secondaryAtlas, atlasSampler, input.uv);
  let waterFootprint = max(length(dpdx(input.worldPos)), length(dpdy(input.worldPos)));
  if (input.clipOrientation > 0.5) {
    var inside = true;
    if (input.clipOrientation < 1.5) { inside = input.localPos.x + input.localPos.y <= 1.0; }
    else if (input.clipOrientation < 2.5) { inside = input.localPos.x >= input.localPos.y; }
    else if (input.clipOrientation < 3.5) { inside = input.localPos.x <= input.localPos.y; }
    else { inside = input.localPos.x + input.localPos.y >= 1.0; }
    if (!inside) { discard; }
  }
  if (input.textureType > 1.5) {
    let c = uniforms.waterControls.x;
    let s = uniforms.waterControls.y;
    let wavePos = vec2f(c * input.worldPos.x + s * input.worldPos.y, -s * input.worldPos.x + c * input.worldPos.y);
    var color: vec3f;
    if (uniforms.oceanWater > 0.5) {
      color = oceanWater(wavePos, uniforms.time, uniforms.zoom, uniforms.tone, waterFootprint, uniforms.strength);
    } else {
      color = legacyWater(wavePos, uniforms.time, uniforms.zoom, uniforms.tone, uniforms.strength);
    }
    let depth = mix(mix(input.color.x, input.color.y, input.localPos.x), mix(input.color.w, input.color.z, input.localPos.x), input.localPos.y);
    color = riverWater(color, input.river, depth, uniforms.time, uniforms.strength);
    var edge = 1.0;
    if (input.waterEdges.x > 0.5) { edge = min(edge, input.localPos.y); }
    if (input.waterEdges.y > 0.5) { edge = min(edge, 1.0 - input.localPos.x); }
    if (input.waterEdges.z > 0.5) { edge = min(edge, 1.0 - input.localPos.y); }
    if (input.waterEdges.w > 0.5) { edge = min(edge, input.localPos.x); }
    color += vec3f(0.03, 0.05, 0.05) * (1.0 - smoothstep(0.0, 0.18, edge));
    color = applySaturation(color, uniforms.saturation);
    if (uniforms.waterControls.w > 0.5) {
      let maxDepth = max(uniforms.waterControls.z, 0.001);
      if (depth < maxDepth) {
        let opacity = clamp(depth / maxDepth, 0.0, 1.0);
        let grainBits = (u32(floor(input.worldPos.x)) * 1664525u) ^ (u32(floor(input.worldPos.y)) * 1013904223u);
        let grain = f32(grainBits & 255u) / 255.0;
        let sand = vec3f(0.76, 0.67, 0.46) + (grain - 0.5) * 0.045;
        color = mix(sand, color, opacity);
      }
    }
    return vec4f(color, 1.0);
  }
  if (input.textureType > 0.5) {
    if (input.textureSource > 0.5) { return secondarySample; }
    return primarySample;
  }
  return input.color;
}`

export class GameWebGPURenderer extends GameWebGLRenderer {
  constructor(textureManager, mapRenderer = null, options = {}) {
    super(null, textureManager, mapRenderer, options)
    this.status = 'idle'
    this.failureReason = null
    this.device = null
    this.context = null
    this.pipeline = null
    this.bindGroup = null
    this.instanceBuffer = null
    this.instanceCapacity = 0
    this.primaryTexture = null
    this.secondaryTexture = null
    this.uploadedPrimaryImage = null
    this.uploadedSecondaryImage = null
    this.validationPending = false
    this.validationCheckScheduled = false
    this.validationComplete = false
    this.lastInstanceCounts = null
    this.timestampSupported = false
    this.timestampQuerySet = null
    this.timestampResolveBuffer = null
    this.timestampReadBuffer = null
    this.timestampReadPending = false
    this.uniformData = new Float32Array(16)
    this.gpuTiming = { available: false, reason: 'not-initialized', milliseconds: null }
    this.needsRestore = false
    this.gpuMemory = new GpuMemoryTracker()
    this.adapterInfo = { vendor: '', architecture: '', device: '', description: '' }
    this.maxBufferSize = null
    this.loggedFailure = null
    this.restoreAttempts = 0
    this.restorePending = false
    this.placeholderTexture = null
    this.usingPlaceholderAtlas = false
    this.frameFallbackReason = null
    this.capabilityUpdate.backend = 'webgpu'
  }

  fail(message, { restore = false } = {}) {
    const reason = message || 'WebGPU initialization failed'
    const alreadyLogged = this.loggedFailure === reason
    this.status = 'failed'
    this.failureReason = reason
    if (restore) this.needsRestore = true
    setRendererBackendFailureSummary(summarizeWebGPUFailure(reason))
    if (alreadyLogged) return
    this.loggedFailure = reason
    console.warn(`[WebGPU] ${reason}`)
  }

  replaceResource(previous, next, bytes, { destroy = false } = {}) {
    if (previous && previous !== next) {
      if (destroy) {
        try {
          previous.destroy?.()
        } catch {
          // A destroyed or lost resource still leaves the tracker.
        }
      }
      this.gpuMemory.release(previous)
    }
    if (next) this.gpuMemory.track(next, bytes)
    return next
  }

  getTopologyBuildSpanId() {
    return PROFILER_SPAN_IDS.WEBGPU_PACK
  }

  beginInitialize(canvas) {
    if (this.status !== 'idle') return this.initializationPromise
    this.status = 'initializing'
    this.initializationPromise = this.initialize(canvas).catch(error => {
      this.fail(error?.message || String(error))
      finishBootGpu()
    })
    return this.initializationPromise
  }

  async initialize(canvas) {
    bootMark('webgpu-init:start')
    reportBootGpuSteps(0)
    if (!navigator?.gpu || !canvas?.getContext) throw new Error('WebGPU is unavailable')
    const adapter = await withTimeout(navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }), 8000, 'WebGPU initialization')
    bootMark('webgpu-init:adapter')
    reportBootGpuSteps(1)
    if (!adapter) throw new Error('No WebGPU adapter is available')
    this.captureAdapterInfo(adapter)
    this.timestampSupported = Boolean(adapter.features?.has?.('timestamp-query'))
    this.device = await withTimeout(this.requestDevice(adapter), 8000, 'WebGPU initialization')
    const initializedDevice = this.device
    initializedDevice.lost?.then(info => {
      if (this.device === initializedDevice) this.handleDeviceLost(info)
    })
    bootMark('webgpu-init:device')
    reportBootGpuSteps(2)
    this.device.onuncapturederror = event => {
      this.fail(`WebGPU uncaptured error: ${event?.error?.message || 'unknown error'}`)
    }
    this.context = canvas.getContext('webgpu')
    if (!this.context) throw new Error('Could not create a WebGPU canvas context')
    this.format = navigator.gpu.getPreferredCanvasFormat()
    this.context.configure({ device: this.device, format: this.format, alphaMode: 'premultiplied' })
    this.device.pushErrorScope('validation')
    const shaderModule = this.device.createShaderModule({ code: WEBGPU_TERRAIN_SHADER })
    const compilationMessages = await withTimeout(this.readShaderCompilationErrors(shaderModule), 8000, 'WebGPU initialization')
    bootMark('webgpu-init:shader')
    this.createPipeline(shaderModule)
    bootMark('webgpu-init:pipeline')
    this.createTimestampResources()
    const pipelineError = await withTimeout(this.device.popErrorScope(), 8000, 'WebGPU initialization')
    if (pipelineError || compilationMessages.length) {
      const detail = [pipelineError?.message, ...compilationMessages].filter(Boolean).join('; ')
      throw new Error(`WebGPU pipeline validation failed: ${detail}`)
    }
    if (this.status === 'failed') throw new Error(this.failureReason || 'WebGPU device lost during initialization')
    this.status = 'ready'
    bootMark('webgpu-init:ready')
    reportBootGpuSteps(3)
    finishBootGpu()
    this.loggedFailure = null
    setRendererBackendFailureSummary(null)

  }

  captureAdapterInfo(adapter) {
    const info = adapter?.info || {}
    this.adapterInfo = {
      vendor: info.vendor || '',
      architecture: info.architecture || '',
      device: info.device || '',
      description: info.description || ''
    }
    this.hardwareGpuAvailable = hasHardwareGpuInfo(this.adapterInfo, adapter?.isFallbackAdapter === true)
    const maxBufferSize = adapter?.limits?.maxBufferSize
    this.maxBufferSize = Number.isFinite(maxBufferSize) ? maxBufferSize : null
  }

  async requestDevice(adapter) {
    if (!this.timestampSupported) return adapter.requestDevice()
    try {
      return await adapter.requestDevice({ requiredFeatures: ['timestamp-query'] })
    } catch {
      this.timestampSupported = false
      return adapter.requestDevice()
    }
  }

  async readShaderCompilationErrors(shaderModule) {
    if (typeof shaderModule?.getCompilationInfo !== 'function') return []
    const info = await shaderModule.getCompilationInfo()
    return (info?.messages || [])
      .filter(message => message.type === 'error')
      .map(message => {
        const line = Number.isFinite(message.lineNum) ? `:${message.lineNum}` : ''
        return `${message.message}${line}`
      })
  }

  createPipeline(shaderModule) {
    const module = shaderModule || this.device.createShaderModule({ code: WEBGPU_TERRAIN_SHADER })
    this.pipeline = this.device.createRenderPipeline({
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'vertexMain',
        buffers: [
          { arrayStride: 8, stepMode: 'vertex', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] },
          { arrayStride: WATER_INSTANCE_STRIDE, stepMode: 'instance', attributes: [
            { shaderLocation: 1, offset: 0, format: 'float32x2' },
            { shaderLocation: 2, offset: 8, format: 'float32x4' },
            { shaderLocation: 3, offset: 24, format: 'float32x4' },
            { shaderLocation: 4, offset: 40, format: 'float32' },
            { shaderLocation: 5, offset: 44, format: 'float32x4' },
            { shaderLocation: 6, offset: 60, format: 'float32' },
            { shaderLocation: 7, offset: 64, format: 'float32' }
          ] }
        ]
      },
      fragment: {
        module,
        entryPoint: 'fragmentMain',
        targets: [{ format: this.format, blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
        } }]
      },
      primitive: { topology: 'triangle-list' }
    })
    this.uniformBuffer = this.replaceResource(
      this.uniformBuffer,
      this.device.createBuffer({ size: 64, usage: BUFFER_USAGE.UNIFORM | BUFFER_USAGE.COPY_DST }),
      64,
      { destroy: true }
    )
    this.quadBuffer = this.replaceResource(
      this.quadBuffer,
      this.device.createBuffer({ size: 48, usage: BUFFER_USAGE.VERTEX | BUFFER_USAGE.COPY_DST }),
      48,
      { destroy: true }
    )
    this.device.queue.writeBuffer(this.quadBuffer, 0, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]))
    this.stats.topologyUploadBytes += 48
    this.diagnostics.addCounter(RENDER_COUNTER_IDS.UPLOAD_BYTES, 48)
  }

  createTimestampResources() {
    if (!this.timestampSupported) {
      this.gpuTiming = { available: false, reason: 'timestamp-query-unavailable', milliseconds: null }
      this.diagnostics.setCapabilities({ backend: 'webgpu', gpuTiming: this.gpuTiming })
      return
    }
    this.timestampQuerySet = this.device.createQuerySet({ type: 'timestamp', count: 2 })
    this.timestampResolveBuffer = this.replaceResource(
      this.timestampResolveBuffer,
      this.device.createBuffer({
        size: 16,
        usage: QUERY_BUFFER_USAGE.QUERY_RESOLVE | QUERY_BUFFER_USAGE.COPY_SRC
      }),
      16,
      { destroy: true }
    )
    this.timestampReadBuffer = this.replaceResource(
      this.timestampReadBuffer,
      this.device.createBuffer({
        size: 16,
        usage: QUERY_BUFFER_USAGE.COPY_DST | QUERY_BUFFER_USAGE.MAP_READ
      }),
      16,
      { destroy: true }
    )
    this.gpuTiming = { available: false, reason: 'pending-first-valid-sample', milliseconds: null }
    this.diagnostics.setCapabilities({ backend: 'webgpu', gpuTiming: this.gpuTiming })
  }

  handleDeviceLost(info = null) {
    this.timestampReadPending = false
    this.gpuTiming = { available: false, reason: 'device-lost', milliseconds: null }
    this.diagnostics.setCapabilities({ backend: 'webgpu', gpuTiming: this.gpuTiming })
    const allowRestore = this.restoreAttempts < 1
    this.restoreAttempts += 1
    this.fail(info?.message || 'WebGPU device lost', { restore: allowRestore })
  }

  restore(canvas) {
    if (this.restorePending) return
    this.restorePending = true
    const previousDevice = this.device
    this.gpuMemory.reset()
    this.status = 'idle'
    this.failureReason = null
    this.loggedFailure = null
    this.device = null
    this.context = null
    this.pipeline = null
    this.bindGroup = null
    this.uniformBuffer = null
    this.quadBuffer = null
    this.timestampQuerySet = null
    this.timestampResolveBuffer = null
    this.timestampReadBuffer = null
    this.instanceBuffer = null
    this.instanceCapacity = 0
    this.uploadedWaterTopology = null
    this.uploadedWaterTopologyVersion = -1
    this.primaryTexture = null
    this.secondaryTexture = null
    this.uploadedPrimaryImage = null
    this.uploadedSecondaryImage = null
    this.validationPending = false
    this.validationCheckScheduled = false
    this.validationComplete = false
    this.timestampReadPending = false
    this.placeholderTexture = null
    this.usingPlaceholderAtlas = false
    this.frameFallbackReason = null
    this.needsRestore = false
    const start = () => {
      this.restorePending = false
      if (this.needsRestore) return
      this.beginInitialize(canvas)
    }
    if (!previousDevice) {
      start()
      return
    }
    try {
      previousDevice.destroy?.()
    } catch {
      // The lost device may already be destroyed.
    }
    const lost = typeof previousDevice.lost?.then === 'function'
      ? previousDevice.lost.catch(() => {})
      : Promise.resolve()
    Promise.race([
      lost,
      new Promise(resolve => setTimeout(resolve, 300))
    ]).then(start)
  }

  getTimestampWrites() {
    if (!this.timestampQuerySet || this.timestampReadPending) return undefined
    return {
      querySet: this.timestampQuerySet,
      beginningOfPassWriteIndex: 0,
      endOfPassWriteIndex: 1
    }
  }

  resolveTimestampQuery(encoder, timestampWrites) {
    if (!timestampWrites) return
    encoder.resolveQuerySet(this.timestampQuerySet, 0, 2, this.timestampResolveBuffer, 0)
    encoder.copyBufferToBuffer(this.timestampResolveBuffer, 0, this.timestampReadBuffer, 0, 16)
    this.timestampReadPending = true
  }

  readTimestampQuery() {
    if (!this.timestampReadPending) return
    const readMode = globalThis.GPUMapMode?.READ ?? 1
    this.timestampReadBuffer.mapAsync(readMode).then(() => {
      const values = new BigUint64Array(this.timestampReadBuffer.getMappedRange())
      const elapsed = values[1] >= values[0] ? Number(values[1] - values[0]) : NaN
      this.timestampReadBuffer.unmap()
      this.timestampReadPending = false
      if (!Number.isFinite(elapsed) || elapsed < 0) {
        this.gpuTiming = { available: false, reason: 'invalid-reading-discarded', milliseconds: null }
      } else {
        this.gpuTiming = { available: true, reason: null, milliseconds: elapsed / 1e6 }
      }
      this.diagnostics.setCapabilities({ backend: 'webgpu', gpuTiming: this.gpuTiming })
    }).catch(() => {
      this.timestampReadPending = false
      this.gpuTiming = { available: false, reason: 'timestamp-read-failed', milliseconds: null }
      this.diagnostics.setCapabilities({ backend: 'webgpu', gpuTiming: this.gpuTiming })
    })
  }

  createTextureFromImage(image, label = 'terrain-atlas') {
    const width = image.width || image.naturalWidth || 1
    const height = image.height || image.naturalHeight || 1
    const texture = this.device.createTexture({
      label,
      size: [width, height, 1],
      format: 'rgba8unorm',
      usage: WEBGPU_ATLAS_TEXTURE_USAGE
    })
    this.device.queue.copyExternalImageToTexture({ source: image }, { texture }, [width, height])
    const uploadBytes = width * height * 4
    this.stats.textureUploadBytes += uploadBytes
    this.diagnostics.addCounter(RENDER_COUNTER_IDS.UPLOAD_BYTES, uploadBytes)
    return { texture, width, height }
  }

  rebuildBindGroup() {
    if (!this.device || !this.pipeline || !this.uniformBuffer || !this.primaryTexture || !this.secondaryTexture) {
      return false
    }
    const sampler = this.device.createSampler({ magFilter: 'nearest', minFilter: 'nearest' })
    this.bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: sampler },
        { binding: 2, resource: this.primaryTexture.createView() },
        { binding: 3, resource: this.secondaryTexture.createView() }
      ]
    })
    return true
  }

  ensurePlaceholderAtlas() {
    if (
      this.usingPlaceholderAtlas &&
      this.placeholderTexture &&
      this.bindGroup &&
      this.primaryTexture === this.placeholderTexture &&
      this.secondaryTexture === this.placeholderTexture
    ) {
      return true
    }
    if (!this.device || !this.pipeline || !this.uniformBuffer) return false
    if (!this.placeholderTexture) {
      const texture = this.device.createTexture({
        label: 'terrain-placeholder-atlas',
        size: [1, 1, 1],
        format: 'rgba8unorm',
        usage: WEBGPU_ATLAS_TEXTURE_USAGE
      })
      this.device.queue.writeTexture(
        { texture },
        PLACEHOLDER_ATLAS_BYTES,
        { bytesPerRow: 256 },
        [1, 1, 1]
      )
      this.placeholderTexture = this.replaceResource(null, texture, 4)
    }
    this.primaryTexture = this.placeholderTexture
    this.secondaryTexture = this.placeholderTexture
    this.usingPlaceholderAtlas = true
    this.uploadedPrimaryImage = null
    this.uploadedSecondaryImage = null
    this.atlasSize = { width: 1, height: 1 }
    this.secondaryAtlasSize = { width: 1, height: 1 }
    return this.rebuildBindGroup()
  }

  syncTextures() {
    const primaryImage = this.textureManager?.primarySpriteSheetImage || null
    // The default map is water-only on the GPU. primarySpriteSheetImage stays
    // null unless an integrated sprite sheet is enabled, but the terrain shader
    // still samples both atlases in uniform control flow. A 1×1 placeholder
    // keeps that legal until a real atlas exists.
    if (!primaryImage) return this.ensurePlaceholderAtlas()

    if (this.usingPlaceholderAtlas) {
      this.usingPlaceholderAtlas = false
      this.uploadedPrimaryImage = null
      this.uploadedSecondaryImage = null
      if (this.secondaryTexture === this.placeholderTexture) this.secondaryTexture = null
      this.placeholderTexture = null
    }

    const secondaryImage = this.getSecondaryAtlasImage() || primaryImage
    let changed = false
    if (primaryImage !== this.uploadedPrimaryImage) {
      const uploaded = this.createTextureFromImage(primaryImage, 'terrain-primary-atlas')
      this.primaryTexture = this.replaceResource(
        this.primaryTexture,
        uploaded.texture,
        estimateTextureBytes({ width: uploaded.width, height: uploaded.height }),
        { destroy: true }
      )
      this.atlasSize = { width: uploaded.width, height: uploaded.height }
      this.uploadedPrimaryImage = primaryImage
      changed = true
    }
    if (secondaryImage !== this.uploadedSecondaryImage) {
      const uploaded = this.createTextureFromImage(secondaryImage, 'terrain-secondary-atlas')
      this.secondaryTexture = this.replaceResource(
        this.secondaryTexture,
        uploaded.texture,
        estimateTextureBytes({ width: uploaded.width, height: uploaded.height }),
        { destroy: true }
      )
      this.secondaryAtlasSize = { width: uploaded.width, height: uploaded.height }
      this.secondaryAtlasImage = secondaryImage
      this.uploadedSecondaryImage = secondaryImage
      changed = true
    }
    if (changed || !this.bindGroup) return this.rebuildBindGroup()
    return true
  }

  beginFrameValidation() {
    if (this.validationPending || this.validationComplete) return
    this.validationPending = true
    this.device.pushErrorScope('validation')
  }

  finishFrameValidation() {
    if (!this.validationPending || this.validationComplete || this.validationCheckScheduled) return
    this.validationCheckScheduled = true
    return withTimeout(this.device.queue.onSubmittedWorkDone(), 8000, 'WebGPU frame submission').then(async() => {
      const error = await withTimeout(this.device.popErrorScope(), 8000, 'WebGPU initialization')
      this.validationPending = false
      this.validationCheckScheduled = false
      if (error) {
        const message = error.message || String(error)
        this.fail(`WebGPU frame validation failed: ${message}`)
        return
      }
      this.validationComplete = true
      this.restoreAttempts = 0
    }).catch(error => {
      this.validationPending = false
      this.validationCheckScheduled = false
      this.fail(error?.message || String(error))
    })
  }

  countInstances(instances) {
    return instances.reduce((counts, instance) => {
      const key = instance.textureType > 1.5
        ? 'water'
        : instance.textureSource > 0.5
          ? 'secondaryAtlas'
          : instance.textureType > 0.5 ? 'primaryAtlas' : 'color'
      counts[key] = (counts[key] || 0) + 1
      return counts
    }, { water: 0, primaryAtlas: 0, secondaryAtlas: 0, color: 0 })
  }

  ensureInstanceBuffer(count) {
    if (this.instanceBuffer && count <= this.instanceCapacity) return
    this.instanceCapacity = Math.max(256, 2 ** Math.ceil(Math.log2(Math.max(1, count))))
    const bytes = this.instanceCapacity * WATER_INSTANCE_STRIDE
    this.instanceBuffer = this.replaceResource(
      this.instanceBuffer,
      this.device.createBuffer({
        size: bytes,
        usage: BUFFER_USAGE.VERTEX | BUFFER_USAGE.COPY_DST
      }),
      bytes,
      { destroy: true }
    )
  }

  packInstances(instances) {
    const data = new Float32Array(instances.length * WATER_INSTANCE_FLOATS)
    instances.forEach((instance, index) => {
      const offset = index * WATER_INSTANCE_FLOATS
      data.set(instance.translation, offset)
      data.set(instance.uvRect, offset + 2)
      data.set(instance.color, offset + 6)
      data[offset + 10] = instance.textureType
      data.set(instance.waterEdges, offset + 11)
      data[offset + 15] = instance.clipOrientation
      data[offset + 16] = instance.textureSource || 0
    })
    return data
  }

  uploadRetainedWaterTopology(topology) {
    const requiredCapacity = topology.data.length / WATER_INSTANCE_FLOATS
    const uploadToken = this.profiler.startSpan(PROFILER_SPAN_IDS.WEBGPU_UPLOAD)
    const newAllocation = !this.instanceBuffer || this.instanceCapacity < requiredCapacity ||
      this.uploadedWaterTopology !== topology
    if (newAllocation) {
      this.instanceCapacity = requiredCapacity
      const bytes = requiredCapacity * WATER_INSTANCE_STRIDE
      this.instanceBuffer = this.replaceResource(
        this.instanceBuffer,
        this.device.createBuffer({
          size: bytes,
          usage: BUFFER_USAGE.VERTEX | BUFFER_USAGE.COPY_DST
        }),
        bytes,
        { destroy: true }
      )
      this.uploadedWaterTopology = topology
      this.uploadedWaterTopologyVersion = -1
    }
    if (this.uploadedWaterTopologyVersion === topology.version) {
      this.profiler.endSpan(uploadToken)
      return
    }

    const chunkCapacity = topology.slotsPerPlane / topology.chunkCount
    let uploadedBytes = 0
    const uploadChunk = chunkIndex => {
      const baseSlot = chunkIndex * chunkCapacity
      const baseCount = topology.baseCounts[chunkIndex]
      const sotSlot = topology.slotsPerPlane + baseSlot
      const sotCount = topology.sotCounts[chunkIndex]
      if (baseCount) {
        this.device.queue.writeBuffer(
          this.instanceBuffer,
          baseSlot * WATER_INSTANCE_STRIDE,
          topology.data,
          baseSlot * WATER_INSTANCE_FLOATS,
          baseCount * WATER_INSTANCE_FLOATS
        )
        uploadedBytes += baseCount * WATER_INSTANCE_STRIDE
      }
      if (sotCount) {
        this.device.queue.writeBuffer(
          this.instanceBuffer,
          sotSlot * WATER_INSTANCE_STRIDE,
          topology.data,
          sotSlot * WATER_INSTANCE_FLOATS,
          sotCount * WATER_INSTANCE_FLOATS
        )
        uploadedBytes += sotCount * WATER_INSTANCE_STRIDE
      }
    }
    if (newAllocation || this.uploadedWaterTopologyVersion !== topology.version - 1) {
      for (let index = 0; index < topology.chunkCount; index++) uploadChunk(index)
    } else {
      for (const chunkIndex of topology.dirtyChunks) uploadChunk(chunkIndex)
    }
    this.uploadedWaterTopologyVersion = topology.version
    this.stats.topologyUploadBytes += uploadedBytes
    this.diagnostics.addCounter(RENDER_COUNTER_IDS.UPLOAD_BYTES, uploadedBytes)
    this.profiler.endSpan(uploadToken)
  }

  drawRetainedWaterPlane(pass, topology, firstChunkX, firstChunkY, lastChunkX, lastChunkY, overlay) {
    const chunkCapacity = topology.slotsPerPlane / topology.chunkCount
    const planeOffset = overlay ? topology.slotsPerPlane : 0
    const counts = overlay ? topology.sotCounts : topology.baseCounts
    let drawCalls = 0
    for (let chunkY = firstChunkY; chunkY <= lastChunkY; chunkY++) {
      for (let chunkX = firstChunkX; chunkX <= lastChunkX; chunkX++) {
        const chunkIndex = chunkY * topology.chunkColumns + chunkX
        const count = counts[chunkIndex]
        if (!count) continue
        const firstSlot = planeOffset + chunkIndex * chunkCapacity
        pass.setVertexBuffer(
          1,
          this.instanceBuffer,
          firstSlot * WATER_INSTANCE_STRIDE,
          count * WATER_INSTANCE_STRIDE
        )
        pass.draw(6, count)
        drawCalls++
      }
    }
    return drawCalls
  }

  updateWaterControls() {
    this.uniformData[12] = Math.cos(WATER_WAVE_DIRECTION * Math.PI / 180)
    this.uniformData[13] = Math.sin(WATER_WAVE_DIRECTION * Math.PI / 180)
    this.uniformData[14] = COASTAL_SHALLOWS_LENGTH / 10
    this.uniformData[15] = COASTAL_SHALLOWS_ENABLED ? 1 : 0
  }

  renderRetainedWater(mapGrid, scrollOffset, canvas, options, dimensions) {
    const topology = this.prepareRetainedWaterTopology(mapGrid, options)
    this.uploadRetainedWaterTopology(topology)
    const sampledTime = Number.isFinite(options.time) ? options.time : performance.now()
    this.uniformData[0] = canvas.width
    this.uniformData[1] = canvas.height
    this.uniformData[2] = dimensions.scrollX
    this.uniformData[3] = dimensions.scrollY
    this.uniformData[4] = dimensions.tileSize
    this.uniformData[5] = dimensions.tileStep
    this.uniformData[6] = sampledTime * WATER_EFFECT_SPEED
    this.uniformData[7] = WATER_EFFECT_ZOOM
    this.uniformData[8] = WATER_EFFECT_TONE
    this.uniformData[9] = WATER_EFFECT_SATURATION
    this.uniformData[10] = USE_OCEAN_WATER_RENDERING && this.hardwareGpuAvailable ? 1 : 0
    this.uniformData[11] = WATER_EFFECT_STRENGTH
    this.updateWaterControls()
    this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformData)
    this.stats.uniformUploadBytes += this.uniformData.byteLength
    this.diagnostics.addCounter(RENDER_COUNTER_IDS.UPLOAD_BYTES, this.uniformData.byteLength)
    this.capabilityUpdate.devicePixelRatio = dimensions.ratio
    this.diagnostics.setCapabilities(this.capabilityUpdate)

    const timestampWrites = this.getTimestampWrites()
    this.beginFrameValidation()
    const encoder = this.device.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.context.getCurrentTexture().createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: 'clear',
        storeOp: 'store'
      }],
      ...(timestampWrites ? { timestampWrites } : {})
    })
    pass.setPipeline(this.pipeline)
    pass.setBindGroup(0, this.bindGroup)
    pass.setVertexBuffer(0, this.quadBuffer)

    const firstChunkX = Math.floor(dimensions.startX / 16)
    const firstChunkY = Math.floor(dimensions.startY / 16)
    const lastChunkX = Math.floor(Math.max(dimensions.startX, dimensions.endX - 1) / 16)
    const lastChunkY = Math.floor(Math.max(dimensions.startY, dimensions.endY - 1) / 16)
    const submitToken = this.profiler.startSpan(PROFILER_SPAN_IDS.WEBGPU_SUBMIT)
    let drawCalls = this.drawRetainedWaterPlane(
      pass,
      topology,
      firstChunkX,
      firstChunkY,
      lastChunkX,
      lastChunkY,
      false
    )
    drawCalls += this.drawRetainedWaterPlane(
      pass,
      topology,
      firstChunkX,
      firstChunkY,
      lastChunkX,
      lastChunkY,
      true
    )
    pass.end()
    this.resolveTimestampQuery(encoder, timestampWrites)
    this.device.queue.submit([encoder.finish()])
    this.profiler.endSpan(submitToken)
    if (timestampWrites) this.readTimestampQuery()
    this.stats.drawCalls += drawCalls
    this.diagnostics.addCounter(RENDER_COUNTER_IDS.DRAW_CALLS, drawCalls)
    this.finishFrameValidation()
    return this.validationComplete
  }

  noteSkippedFrame(reason) {
    this.frameFallbackReason = reason
    return false
  }

  abortOpenValidationScope() {
    if (!this.validationPending || this.validationComplete || this.validationCheckScheduled) return
    this.validationPending = false
    try {
      const pending = this.device?.popErrorScope?.()
      if (pending && typeof pending.then === 'function') pending.catch(() => {})
    } catch {
      // An unbalanced scope still must not pin every later frame to WebGL.
    }
  }

  render(mapGrid, scrollOffset, canvas, options = {}) {
    this.frameFallbackReason = null
    if (!canvas) return this.noteSkippedFrame('not-ready')
    if (!mapGrid?.length) return this.noteSkippedFrame('no-instances')
    if (this.needsRestore) {
      this.restore(canvas)
      return this.noteSkippedFrame('restore')
    }
    if (this.status === 'idle') this.beginInitialize(canvas)
    if (this.status === 'failed') return this.noteSkippedFrame('failed')
    if (this.status !== 'ready') return this.noteSkippedFrame('not-ready')
    if (this.validationPending && !this.validationComplete) return this.noteSkippedFrame('validation-pending')
    try {
      if (!this.syncTextures()) return this.noteSkippedFrame('texture-sync-failed')
      const ratio = getCanvasPixelRatio(canvas)
      const tileStep = TILE_SIZE * ratio
      const tileSize = (TILE_SIZE + 1) * ratio
      const scrollX = (scrollOffset?.x || 0) * ratio
      const scrollY = (scrollOffset?.y || 0) * ratio
      const buffer = 2
      const startX = Math.max(0, Math.floor(scrollX / tileStep) - buffer)
      const startY = Math.max(0, Math.floor(scrollY / tileStep) - buffer)
      const endX = Math.min(mapGrid[0].length, startX + Math.ceil(canvas.width / tileStep) + buffer * 2 + 1)
      const endY = Math.min(mapGrid.length, startY + Math.ceil(canvas.height / tileStep) + buffer * 2 + 1)
      if (options.waterOnly) {
        const drew = this.renderRetainedWater(mapGrid, scrollOffset, canvas, options, {
          ratio,
          tileStep,
          tileSize,
          scrollX,
          scrollY,
          startX,
          startY,
          endX,
          endY
        })
        return drew ? true : this.noteSkippedFrame('validation-pending')
      }
      const instances = this.buildTileInstances(mapGrid, startX, startY, endX, endY, options)
      if (!instances.length) return this.noteSkippedFrame('no-instances')
      this.lastInstanceCounts = this.countInstances(instances)

      this.ensureInstanceBuffer(instances.length)
      const packed = this.packInstances(instances)
      this.device.queue.writeBuffer(this.instanceBuffer, 0, packed)
      this.uniformData.set([
        canvas.width, canvas.height, scrollX, scrollY, tileSize, tileStep,
        (Number.isFinite(options.time) ? options.time : performance.now()) * WATER_EFFECT_SPEED,
        WATER_EFFECT_ZOOM, WATER_EFFECT_TONE, WATER_EFFECT_SATURATION,
        USE_OCEAN_WATER_RENDERING && this.hardwareGpuAvailable ? 1 : 0, WATER_EFFECT_STRENGTH
      ])
      this.updateWaterControls()
      this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformData)
      const uploadBytes = packed.byteLength + this.uniformData.byteLength
      this.stats.topologyUploadBytes += packed.byteLength
      this.stats.uniformUploadBytes += this.uniformData.byteLength
      this.diagnostics.addCounter(RENDER_COUNTER_IDS.UPLOAD_BYTES, uploadBytes)
      this.capabilityUpdate.devicePixelRatio = ratio
      this.diagnostics.setCapabilities(this.capabilityUpdate)
      const timestampWrites = this.getTimestampWrites()
      this.beginFrameValidation()
      const encoder = this.device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: this.context.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store'
        }],
        ...(timestampWrites ? { timestampWrites } : {})
      })
      pass.setPipeline(this.pipeline)
      pass.setBindGroup(0, this.bindGroup)
      pass.setVertexBuffer(0, this.quadBuffer)
      pass.setVertexBuffer(1, this.instanceBuffer)
      pass.draw(6, instances.length)
      pass.end()
      this.resolveTimestampQuery(encoder, timestampWrites)
      this.device.queue.submit([encoder.finish()])
      if (timestampWrites) this.readTimestampQuery()
      this.stats.drawCalls++
      this.diagnostics.addCounter(RENDER_COUNTER_IDS.DRAW_CALLS)
      this.finishFrameValidation()
      return this.validationComplete ? true : this.noteSkippedFrame('validation-pending')
    } catch (error) {
      this.abortOpenValidationScope()
      this.fail(error?.message || String(error))
      return this.noteSkippedFrame('failed')
    }
  }

  getStatus() {
    return {
      hardware: this.hardwareGpuAvailable === true,
      status: this.status,
      failureReason: this.failureReason,
      validationPending: this.validationPending,
      validationComplete: this.validationComplete,
      instanceCounts: this.lastInstanceCounts,
      topologyRevision: this.waterTopology?.revision ?? null,
      topologyBuffer: this.instanceBuffer,
      topologyData: this.waterTopology?.data || null,
      timestampCapability: this.timestampSupported ? 'supported' : 'unsupported',
      gpuTiming: { ...this.gpuTiming },
      adapterInfo: { ...this.adapterInfo },
      maxBufferSize: this.maxBufferSize,
      bytesInUse: this.gpuMemory.bytesInUse,
      stats: { ...this.stats }
    }
  }
}

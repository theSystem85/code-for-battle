import {
  configureMilestoneVideo,
  milestoneSignalMotionEnabled,
  milestoneVideoPlacement,
  MILESTONE_PRESENTATION_FADE_MS,
  MILESTONE_SIGNAL_ACQUIRE_CLASS,
  MILESTONE_SIGNAL_ACQUIRE_MS,
  MILESTONE_SIGNAL_CHIRP,
  MILESTONE_SIGNAL_CHIRP_VOLUME,
  MILESTONE_SIGNAL_RELEASE_CLASS,
  MILESTONE_SIGNAL_RELEASE_MS,
  portraitMinimapOverlayCss,
  PORTRAIT_VIDEO_SLIDE_MS
} from './milestoneVideoPresentation.js'
// ui/videoOverlay.js
import { MILESTONE_VIDEO_CROPS } from './milestoneVideoCrop.js'
import { getMasterVolume, playSound } from '../sound.js'
import { isHeadlessAudioMuted } from '../utils/headlessAudioMute.js'
import { showNotification } from './notifications.js'
import { configureAudioElement } from '../pwa/audioElementPolicy.js'
import { isEffectivelyOffline, shouldSkipMilestoneVideo } from '../pwa/offlineState.js'
import {
  computeMilestoneVideoOpacity,
  takePreloadedMilestoneMedia
} from './milestoneMediaCache.js'
import {
  applyMilestoneVideoAudioState,
  MILESTONE_NARRATION_GAIN,
  MILESTONE_VIDEO_BED_GAIN,
  milestoneClipIsEmbeddedAudioOnly,
  playMilestoneVideoWithAudioPolicy,
  resolveMilestonePlaybackVolume
} from './milestoneAudioMode.js'
import {
  milestoneAudioPublicPath,
  milestoneMediaErrorIsUnsupported,
  milestoneMediaFailureIsUnsupported,
  milestoneResponseStatus,
  milestoneVideoIsPending,
  milestoneVideoPublicPath
} from './milestoneVideoAssets.js'

function waitForMediaEvent(media, eventName, timeoutMs) {
  if (!media) return Promise.reject(new Error('missing media'))
  if (eventName === 'canplay' && media.readyState >= 2) return Promise.resolve()
  if (eventName === 'canplaythrough' && media.readyState >= 4) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup()
      reject(new Error(`Media ${eventName} timeout`))
    }, timeoutMs)
    const onReady = () => {
      cleanup()
      resolve()
    }
    const onError = (event) => {
      cleanup()
      reject(event)
    }
    const cleanup = () => {
      clearTimeout(timeout)
      media.removeEventListener(eventName, onReady)
      media.removeEventListener('error', onError)
    }
    media.addEventListener(eventName, onReady, { once: true })
    media.addEventListener('error', onError, { once: true })
  })
}

/**
 * Video overlay system for playing milestone videos over the minimap
 * Provides synchronized audio-visual feedback for game achievements
 */
export class VideoOverlay {
  constructor() {
    this.isPlaying = false
    this.currentVideo = null
    this.currentAudio = null
    this.overlayElement = null
    this.videoQueue = []
    this.playbackStartedAt = 0
    this.entranceAnimation = null
    this.usesEmbeddedAudio = false
    this.lastAudioFade = 1
    this.milestoneAudioMuted = false
    this.milestoneMasterVolume = 1
    this.embeddedUnmutePending = false
    this.embeddedUnmuteRetry = null
    this.audioFadeFrame = 0
    this.boundAudioFadeStep = () => {
      this.audioFadeFrame = 0
      if (!this.isPlaying) return
      this.applyMilestoneAudioFade(this.getMilestoneVideoOpacity())
      this.audioFadeFrame = requestAnimationFrame(this.boundAudioFadeStep)
    }
    this.nativePresentation = false
    this.presentationReady = false
    this.fadeOutTimer = 0
    this.signalTimer = 0
    this.boundPortraitVideoTap = (event) => this.dismissPortraitVideoOnTap(event)
    this.createOverlayElement()
    this.updatePresentation = () => this.updateVideoPlacement()
    window.addEventListener('resize', this.updatePresentation)
    window.addEventListener('pointerup', this.boundPortraitVideoTap, true)
    this.layoutObserver = new window.MutationObserver(this.updatePresentation)
    this.layoutObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    const minimap = document.getElementById('minimap')
    if (minimap && typeof window.ResizeObserver !== 'undefined') {
      this.minimapObserver = new window.ResizeObserver(this.updatePresentation)
      this.minimapObserver.observe(minimap)
    }
  }

  /**
   * Create the video overlay DOM element
   */
  createOverlayElement() {
    this.overlayElement = document.createElement('div')
    this.overlayElement.id = 'video-overlay'
    this.overlayElement.className = 'video-overlay hidden'

    this.overlayElement.innerHTML = `
      <div class="video-container">
        <video class="milestone-video" muted autoplay playsinline webkit-playsinline preload="auto">
          Your browser does not support the video tag.
        </video>
        <div class="signal-fx" aria-hidden="true">
          <span class="signal-scan"></span>
          <span class="signal-slice signal-slice-a"></span>
          <span class="signal-slice signal-slice-b"></span>
          <span class="signal-slice signal-slice-c"></span>
        </div>
        <div class="video-controls">
          <div class="milestone-info">
            <h3 class="milestone-title"></h3>
            <p class="milestone-description"></p>
          </div>
          <button class="skip-video-btn">Skip</button>
        </div>
      </div>
    `

    // Add CSS styles
    this.addStyles()

    // Append to body
    document.body.appendChild(this.overlayElement)

    // Set up event listeners
    this.setupEventListeners()
  }

  /**
   * Add CSS styles for the video overlay
   */
  addStyles() {
    const style = document.createElement('style')
    style.textContent = `
      .video-overlay {
        position: fixed;
        top: -1000px;
        left: -1000px;
        width: 240px;
        height: 160px;
        z-index: -1;
        background: rgba(0, 0, 0, 0.95);
        border-radius: 8px;
        transition: none;
        overflow: hidden;
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
      }

      .video-overlay.hidden {
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
      }

      .video-overlay.show {
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
      }

      .video-container {
        width: 100%;
        height: 100%;
        position: relative;
        display: flex;
        flex-direction: column;
      }

      .milestone-video {
        width: 100%;
        height: 100%;
        object-fit: fill;
        background: #000;
      }

      .video-controls {
        padding: 8px;
        background: rgba(0, 0, 0, 0.8);
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-grow: 1;
      }

      .milestone-info {
        flex-grow: 1;
        margin-right: 10px;
      }

      .milestone-title {
        color: #00ff00;
        font-size: 12px;
        margin: 0 0 4px 0;
        font-weight: bold;
        text-shadow: 0 0 4px rgba(0, 255, 0, 0.5);
      }

      .milestone-description {
        color: #ffffff;
        font-size: 10px;
        margin: 0;
        opacity: 0.8;
        line-height: 1.2;
      }

      .skip-video-btn {
        background: rgba(255, 0, 0, 0.8);
        color: white;
        border: 1px solid #ff0000;
        padding: 4px 8px;
        font-size: 10px;
        cursor: pointer;
        border-radius: 3px;
        transition: background 0.2s;
      }

      .skip-video-btn:hover {
        background: rgba(255, 0, 0, 1);
      }



      .video-overlay.priority-high {
        box-shadow: 0 4px 20px rgba(255, 102, 0, 0.5);
      }

      .video-overlay.priority-high .milestone-title {
        color: #ff6600;
        text-shadow: 0 0 4px rgba(255, 102, 0, 0.5);
      }

      .video-overlay.priority-medium {
        box-shadow: 0 4px 20px rgba(255, 255, 0, 0.3);
      }

      .video-overlay.priority-medium .milestone-title {
        color: #ffff00;
        text-shadow: 0 0 4px rgba(255, 255, 0, 0.5);
      }
    `
    style.textContent += `
      .video-overlay.native-video {
        z-index: 30;
        border-radius: 0;
        background: transparent;
        visibility: visible;
        transition: opacity 400ms ease;
        will-change: opacity;
      }
      .video-overlay.native-video.show { opacity: 1; visibility: visible; }
      .video-overlay.native-video .video-controls { display: none; }
      .video-overlay.native-video .milestone-video {
        display: block;
        filter: none;
        mix-blend-mode: normal;
        transform: none;
      }
      .video-overlay.native-video { box-shadow: none; }
      ${portraitMinimapOverlayCss('condensed')}
      ${portraitMinimapOverlayCss('collapsed')}
      body.mobile-portrait.sidebar-condensed #video-overlay.native-video.entering {
        background: #000;
        opacity: 1;
        transition: none;
      }
      body.mobile-portrait.sidebar-condensed #video-overlay.native-video.entering .milestone-video {
        visibility: hidden;
      }
      body.mobile-portrait #video-overlay.native-video.show {
        pointer-events: auto;
        cursor: pointer;
        touch-action: manipulation;
      }
      .signal-fx {
        display: none;
        position: absolute;
        inset: 0;
        overflow: hidden;
        pointer-events: none;
        z-index: 2;
      }
      .video-overlay.native-video.${MILESTONE_SIGNAL_ACQUIRE_CLASS},
      .video-overlay.native-video.${MILESTONE_SIGNAL_RELEASE_CLASS} {
        visibility: visible;
      }
      .video-overlay.native-video.${MILESTONE_SIGNAL_ACQUIRE_CLASS} {
        transition: none;
        opacity: 1;
      }
      .video-overlay.native-video.${MILESTONE_SIGNAL_ACQUIRE_CLASS} .signal-fx,
      .video-overlay.native-video.${MILESTONE_SIGNAL_RELEASE_CLASS} .signal-fx {
        display: block;
      }
      .video-overlay.native-video.${MILESTONE_SIGNAL_ACQUIRE_CLASS} .milestone-video,
      .video-overlay.native-video.${MILESTONE_SIGNAL_RELEASE_CLASS} .milestone-video {
        animation: milestone-signal-picture ${MILESTONE_SIGNAL_ACQUIRE_MS}ms steps(8, end) both;
        will-change: transform, filter, clip-path;
      }
      .video-overlay.native-video.${MILESTONE_SIGNAL_RELEASE_CLASS} .milestone-video {
        animation-duration: ${MILESTONE_SIGNAL_RELEASE_MS}ms;
        animation-direction: reverse;
      }
      .signal-scan {
        position: absolute;
        inset: 0;
        background: repeating-linear-gradient(
          to bottom,
          rgba(0, 0, 0, 0.55) 0 1px,
          transparent 1px 4px
        );
        mix-blend-mode: multiply;
        opacity: 0.85;
        animation: milestone-signal-flicker ${MILESTONE_SIGNAL_ACQUIRE_MS}ms steps(6, end) both;
      }
      .signal-slice {
        position: absolute;
        left: 0;
        right: 0;
        height: 12%;
        background: linear-gradient(90deg, rgba(255, 32, 48, 0.55), rgba(32, 220, 255, 0.5));
        mix-blend-mode: screen;
        animation: milestone-signal-slice ${MILESTONE_SIGNAL_ACQUIRE_MS}ms steps(5, end) both;
      }
      .signal-slice-a { top: 18%; }
      .signal-slice-b { top: 46%; animation-delay: 40ms; }
      .signal-slice-c { top: 72%; animation-delay: 70ms; }
      .video-overlay.native-video.${MILESTONE_SIGNAL_RELEASE_CLASS} .signal-scan,
      .video-overlay.native-video.${MILESTONE_SIGNAL_RELEASE_CLASS} .signal-slice {
        animation-duration: ${MILESTONE_SIGNAL_RELEASE_MS}ms;
        animation-direction: reverse;
      }
      @keyframes milestone-signal-picture {
        0% {
          transform: translate3d(-6px, 0, 0);
          filter: drop-shadow(5px 0 0 rgba(255, 40, 48, 0.9)) drop-shadow(-5px 0 0 rgba(40, 220, 255, 0.85)) contrast(1.45) saturate(1.3);
          clip-path: inset(6% 0 68% 0);
        }
        16% {
          transform: translate3d(7px, 1px, 0);
          filter: drop-shadow(-6px 0 0 rgba(255, 0, 64, 0.85)) drop-shadow(4px 0 0 rgba(0, 160, 255, 0.8)) contrast(1.6);
          clip-path: inset(38% 0 34% 0);
        }
        32% {
          transform: translate3d(-4px, -1px, 0);
          filter: drop-shadow(4px 0 0 rgba(255, 80, 0, 0.75)) drop-shadow(-3px 0 0 rgba(0, 255, 190, 0.7));
          clip-path: inset(58% 0 14% 0);
        }
        48% {
          transform: translate3d(3px, 0, 0);
          filter: drop-shadow(-3px 0 0 rgba(255, 0, 40, 0.65)) drop-shadow(3px 0 0 rgba(0, 210, 255, 0.6)) contrast(1.25);
          clip-path: inset(22% 0 52% 0);
        }
        64% {
          transform: translate3d(-2px, 0, 0);
          filter: drop-shadow(2px 0 0 rgba(255, 0, 0, 0.45)) drop-shadow(-2px 0 0 rgba(0, 255, 255, 0.4));
          clip-path: inset(0 0 0 0);
        }
        80% {
          transform: translate3d(1px, 0, 0);
          filter: drop-shadow(1px 0 0 rgba(255, 0, 0, 0.28)) drop-shadow(-1px 0 0 rgba(0, 255, 255, 0.24));
          clip-path: none;
        }
        100% {
          transform: none;
          filter: none;
          clip-path: none;
        }
      }
      @keyframes milestone-signal-flicker {
        0% { opacity: 0.95; transform: translate3d(0, 0, 0); }
        25% { opacity: 0.25; transform: translate3d(0, -2px, 0); }
        50% { opacity: 0.8; transform: translate3d(0, 1px, 0); }
        75% { opacity: 0.35; }
        100% { opacity: 0; transform: none; }
      }
      @keyframes milestone-signal-slice {
        0% { transform: translate3d(-14%, 0, 0); opacity: 0.95; }
        40% { transform: translate3d(12%, 0, 0); opacity: 0.75; }
        100% { transform: translate3d(0, 0, 0); opacity: 0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .video-overlay.native-video.${MILESTONE_SIGNAL_ACQUIRE_CLASS},
        .video-overlay.native-video.${MILESTONE_SIGNAL_RELEASE_CLASS} {
          transition: opacity ${MILESTONE_PRESENTATION_FADE_MS}ms ease;
        }
        .video-overlay.native-video.${MILESTONE_SIGNAL_ACQUIRE_CLASS} .milestone-video,
        .video-overlay.native-video.${MILESTONE_SIGNAL_RELEASE_CLASS} .milestone-video,
        .video-overlay.native-video .signal-scan,
        .video-overlay.native-video .signal-slice {
          animation: none;
          filter: none;
          transform: none;
          clip-path: none;
        }
        .video-overlay.native-video .signal-fx { display: none; }
      }
    `
    document.head.appendChild(style)
  }

  /**
   * Set up event listeners for video controls
   */
  setupEventListeners() {
    const skipBtn = this.overlayElement.querySelector('.skip-video-btn')
    const video = this.overlayElement.querySelector('.milestone-video')
    skipBtn.addEventListener('click', () => {
      this.stopCurrentVideo()
    })

    // Handle video end
    video.addEventListener('ended', () => {
      // Add a small delay to prevent race conditions
      setTimeout(() => {
        if (this.isPlaying && this.currentVideo === video) {
          this.stopCurrentVideo()
        }
      }, 100)
    })

    // Handle video errors with better error information
    video.addEventListener('error', (e) => {
      // Only log/handle error if video is currently active and not during cleanup
      if (this.isPlaying && this.currentVideo === video && video.src) {
        window.logger.warn('Video playback error (video may have ended normally):', {
          error: e,
          videoSrc: video.src,
          networkState: video.networkState,
          readyState: video.readyState,
          currentTime: video.currentTime,
          duration: video.duration,
          errorCode: video.error?.code,
          errorMessage: video.error?.message
        })

        // Only stop if we're actually playing and this is a real error
        this.stopCurrentVideo()
      } else {
        // Silently ignore errors during cleanup or when video is not active
        console.debug('Video error during cleanup (ignored):', e.type)
      }
    })
  }

  /**
   * Play a milestone video with synchronized audio
   */
  async playMilestoneVideo(videoFile, audioFile, milestoneInfo = {}) {
    if (milestoneVideoIsPending(videoFile)) {
      window.logger?.info?.('Milestone video is not generated yet:', videoFile)
      return
    }
    if (shouldSkipMilestoneVideo(isEffectivelyOffline())) {
      await this.playNarrationWithoutVideo(audioFile, milestoneInfo)
      return
    }

    // If already playing, queue the video
    if (this.isPlaying) {
      this.videoQueue.push({ videoFile, audioFile, milestoneInfo })
      return
    }

    this.isPlaying = true
    try {
      const titleElement = this.overlayElement.querySelector('.milestone-title')
      const descriptionElement = this.overlayElement.querySelector('.milestone-description')
      const baseFilename = String(videoFile || '').replace(/\.mp4$/i, '')
      const preloaded = takePreloadedMilestoneMedia(baseFilename)
      let video = this.overlayElement.querySelector('.milestone-video')
      let usedPreloadedVideo = false

      // Set milestone info
      titleElement.textContent = milestoneInfo.title || 'Milestone Achieved'
      descriptionElement.textContent = milestoneInfo.description || ''

      // Set priority styling
      this.overlayElement.className = 'video-overlay'
      configureMilestoneVideo(video)
      video.removeAttribute('autoplay')

      // Load video with comprehensive error handling
      const tryLoadVideo = async(videoPath) => {
        return new Promise((resolve, reject) => {
          const video = this.overlayElement.querySelector('.milestone-video')

          // Add timeout to prevent hanging
          const timeout = setTimeout(() => {
            video.removeEventListener('canplay', onLoad)
            video.removeEventListener('error', onError)
            reject(new Error(`Video load timeout for ${videoPath}`))
          }, 10000) // 10 second timeout

          const onLoad = () => {
            clearTimeout(timeout)
            video.removeEventListener('canplay', onLoad)
            video.removeEventListener('error', onError)
            resolve()
          }

          const onError = (e) => {
            clearTimeout(timeout)
            window.logger.warn('Video failed to load:', videoPath, e)
            video.removeEventListener('canplay', onLoad)
            video.removeEventListener('error', onError)
            reject(e)
          }

          video.addEventListener('canplay', onLoad, { once: true })
          video.addEventListener('error', onError, { once: true })

          // Set video source
          video.src = videoPath
          video.load() // Explicitly trigger load
        })
      }

      if (preloaded?.video) {
        try {
          if (preloaded.video.readyState < 2) {
            await waitForMediaEvent(preloaded.video, 'canplay', 10000)
          }
          video = preloaded.video
          usedPreloadedVideo = true
        } catch (preloadError) {
          window.logger.warn('Preloaded milestone video was not ready, loading normally:', preloadError)
          try {
            preloaded.video.pause()
            preloaded.video.removeAttribute('src')
            if (preloaded.video.parentNode) preloaded.video.parentNode.removeChild(preloaded.video)
          } catch {
            // The normal load path below still plays the milestone.
          }
        }
      }

      // Try multiple video paths when nothing is already buffered.
      let videoLoaded = usedPreloadedVideo
      if (!videoLoaded) {
        const videoPaths = [
          milestoneVideoPublicPath(videoFile)
        ]
        for (const path of videoPaths) {
          try {
            await tryLoadVideo(path)
            video = this.overlayElement.querySelector('.milestone-video')
            videoLoaded = true
            break
          } catch (e) {
            window.logger.warn(`Failed to load video from ${path}:`, e)
          }
        }
      }

      if (!videoLoaded) {
        const failedVideo = this.overlayElement.querySelector('.milestone-video')
        const status = milestoneResponseStatus(
          failedVideo?.currentSrc || failedVideo?.src,
          typeof performance !== 'undefined' && performance.getEntriesByType
            ? performance.getEntriesByType('resource')
            : []
        )
        const detail = `Failed to load milestone video: ${videoFile}`
        // A 200/206 that still cannot decode is an unsupported codec. A missing
        // file stays a console error so a real 404 is visible.
        if (milestoneMediaFailureIsUnsupported(status) || milestoneMediaErrorIsUnsupported(failedVideo?.error)) {
          window.logger?.warn?.(detail)
        } else console.error(detail)
        this.stopCurrentVideo()
        return
      }

      // The narrator MP3 and the video soundtrack play together. The MP3 is the
      // voice. The mp4 audio, when the file has a track, stays under that voice.
      // A missing MP3 leaves the embedded track as the only audio.
      let audioFromPreload = false
      const preloadedAudio = preloaded?.audio
      const preloadedAudioUnusable = !preloadedAudio || preloaded.audioFailed || preloadedAudio.error
      if (usedPreloadedVideo && preloadedAudio && !preloadedAudioUnusable) {
        this.currentAudio = preloadedAudio
        audioFromPreload = true
      } else if (audioFile) {
        this.currentAudio = await this.loadCompanionAudio(audioFile)
        if (!this.currentAudio) {
          window.logger.warn('No separate milestone MP3. Playing audio embedded in the video.')
        }
      }

      if (usedPreloadedVideo) {
        const placeholder = this.overlayElement.querySelector('.milestone-video')
        video.className = 'milestone-video'
        video.removeAttribute('style')
        placeholder.replaceWith(video)
      }
      this.currentVideo = video
      this.presentationReady = false
      this.playbackStartedAt = 0
      const crop = MILESTONE_VIDEO_CROPS[baseFilename]
      // Static sizing crops baked bars without canvas copies or per-frame layout.
      video.style.width = crop ? `${crop.frameWidth / crop.width * 100}%` : '100%'
      video.style.height = crop ? `${crop.frameHeight / crop.height * 100}%` : '100%'
      video.style.marginLeft = crop ? `${-crop.x / crop.width * 100}%` : '0'
      this.updateVideoPlacement()
      video.ontimeupdate = () => {
        if (this.currentVideo === video && this.nativePresentation &&
          Number.isFinite(video.duration) && video.duration - video.currentTime <= 0.4) {
          this.stopCurrentVideo()
        }
      }
      configureMilestoneVideo(video)
      video.removeAttribute('autoplay')
      this.usesEmbeddedAudio = !this.currentAudio
      this.lastAudioFade = 0
      this.rememberMilestoneMute()
      if (video.dataset) {
        video.dataset.milestoneBase = baseFilename
        video.dataset.milestoneAudio = this.currentAudio ? 'mixed' : 'embedded'
      }

      video.onended = () => {
        if (this.isPlaying && this.currentVideo === video) this.stopCurrentVideo()
      }
      video.onerror = () => {
        if (this.isPlaying && this.currentVideo === video && video.src) this.stopCurrentVideo()
      }

      const overlay = this.overlayElement
      const placement = milestoneVideoPlacement(document.body, null)
      if (placement?.layout === 'condensed' && milestoneSignalMotionEnabled() && overlay.animate) {
        overlay.classList.add('entering')
        const entrance = overlay.animate([
          { transform: 'translateX(calc(-100% - var(--safe-area-left, 0px)))' },
          { transform: 'translateX(0)' }
        ], { duration: PORTRAIT_VIDEO_SLIDE_MS, easing: 'ease-out' })
        this.entranceAnimation = entrance
        await entrance.finished.catch(() => {})
        if (this.entranceAnimation !== entrance) return
        this.entranceAnimation = null
      }

      video.addEventListener('playing', () => {
        this.revealPlayingVideo(video)
      }, { once: true })
      try {
        const playback = await playMilestoneVideoWithAudioPolicy(
          video,
          Boolean(this.currentAudio),
          this.computeMilestoneVideoVolume(0),
          this.milestoneAudioMuted
        )
        if (playback.blockedByAutoplay) {
          window.logger.warn('Unmuted milestone playback was blocked. Picture is muted until the next gesture.')
          this.armEmbeddedUnmuteGesture(video)
        }
      } catch (playError) {
        console.error('Video play() failed:', playError)
        if (playError.name === 'NotAllowedError') {
          window.logger.warn('Video autoplay blocked by browser - user interaction required')
        } else if (playError.name === 'NotSupportedError') {
          window.logger.warn('Video format not supported')
        }
        throw playError
      }

      this.startAudioFadeLoop()

      // Synchronize companion audio. A preloaded MP3 may still be buffering.
      if (this.currentAudio && !this.usesEmbeddedAudio) {
        this.watchCompanionAudio(this.currentAudio, audioFromPreload)
      }

    } catch (error) {
      console.error('Failed to play milestone video:', error)
      // Ensure cleanup happens even if there's an error
      if (this.isPlaying) {
        this.stopCurrentVideo()
      }
    }
  }

  /**
   * Stop current video and play next in queue
   */
  revealPlayingVideo(video) {
    if (this.currentVideo !== video || !this.isPlaying || this.fadeOutTimer) return
    this.presentationReady = true
    this.playbackStartedAt = performance.now()
    // Drop the inline none left by the previous clip so the portrait tap rule can apply.
    this.overlayElement.style.pointerEvents = ''
    this.overlayElement.classList.remove('entering')
    this.overlayElement.classList.add('show')
    this.beginSignalAcquire()
  }

  beginSignalAcquire() {
    if (!this.nativePresentation || !this.overlayElement) return
    this.overlayElement.classList.remove(MILESTONE_SIGNAL_RELEASE_CLASS)
    if (!milestoneSignalMotionEnabled()) return
    this.overlayElement.classList.add(MILESTONE_SIGNAL_ACQUIRE_CLASS)
    clearTimeout(this.signalTimer)
    this.signalTimer = setTimeout(() => {
      this.signalTimer = 0
      this.overlayElement?.classList.remove(MILESTONE_SIGNAL_ACQUIRE_CLASS)
    }, MILESTONE_SIGNAL_ACQUIRE_MS)
    this.playSignalChirp()
  }

  playSignalChirp() {
    // Vitest resolves fetch in Node, which rejects the relative sound path.
    // The browser page still plays the registered chirp.
    if (import.meta.env.VITEST) return
    try {
      playSound(MILESTONE_SIGNAL_CHIRP, MILESTONE_SIGNAL_CHIRP_VOLUME)
    } catch {
      // A missing UI buffer must not block the clip.
    }
  }

  clearSignalMotion() {
    clearTimeout(this.signalTimer)
    this.signalTimer = 0
    this.overlayElement?.classList.remove(MILESTONE_SIGNAL_ACQUIRE_CLASS, MILESTONE_SIGNAL_RELEASE_CLASS)
  }

  dismissPortraitVideoOnTap(event) {
    if (!this.isPlaying || !this.presentationReady || !this.nativePresentation || this.fadeOutTimer) return
    if (!document.body?.classList.contains('mobile-portrait')) return
    if (!this.overlayElement?.classList.contains('show')) return
    const target = event?.target
    if (!target || !this.overlayElement.contains(target)) return
    if (event.button != null && event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    this.stopCurrentVideo()
  }

  updateVideoPlacement() {
    const rect = document.getElementById('minimap')?.getBoundingClientRect()
    const placement = milestoneVideoPlacement(document.body, rect)
    this.nativePresentation = Boolean(placement)
    this.overlayElement.classList.toggle('native-video', this.nativePresentation)
    if (!placement) return
    if (placement.mode === 'portrait-minimap') {
      // CSS owns the portrait anchor, including safe-area insets.
      // Inline pixel styles would freeze the old edge.
      for (const key of ['left', 'top', 'right', 'bottom', 'width', 'height']) {
        this.overlayElement.style[key] = ''
      }
      return
    }
    this.overlayElement.style.right = ''
    this.overlayElement.style.bottom = ''
    for (const key of ['left', 'top', 'width', 'height']) {
      this.overlayElement.style[key] = `${placement[key]}px`
    }
  }

  stopCurrentVideo(immediate = false) {
    if (this.fadeOutTimer && !immediate) return
    if (!immediate && this.isPlaying && this.nativePresentation && this.presentationReady) {
      this.overlayElement.classList.remove('show', MILESTONE_SIGNAL_ACQUIRE_CLASS)
      clearTimeout(this.signalTimer)
      this.signalTimer = 0
      if (milestoneSignalMotionEnabled()) {
        this.overlayElement.classList.add(MILESTONE_SIGNAL_RELEASE_CLASS)
      }
      this.fadeOutTimer = setTimeout(() => {
        this.fadeOutTimer = 0
        this.stopCurrentVideo(true)
      }, MILESTONE_PRESENTATION_FADE_MS)
      return
    }
    clearTimeout(this.fadeOutTimer)
    this.fadeOutTimer = 0
    this.clearSignalMotion()
    this.entranceAnimation?.cancel()
    this.entranceAnimation = null
    this.overlayElement?.classList.remove('entering')
    // Prevent multiple calls during cleanup
    if (!this.isPlaying) {
      return
    }

    this.isPlaying = false
    this.playbackStartedAt = 0
    this.usesEmbeddedAudio = false
    this.stopAudioFadeLoop()
    this.clearEmbeddedUnmuteGesture()

    // Hide overlay completely
    this.overlayElement.classList.remove('show')
    this.overlayElement.classList.remove('native-video')
    this.overlayElement.classList.remove(MILESTONE_SIGNAL_ACQUIRE_CLASS, MILESTONE_SIGNAL_RELEASE_CLASS)
    this.overlayElement.style.pointerEvents = 'none'

    // Stop and clean up video with error handling
    if (this.currentVideo) {
      const playing = this.currentVideo
      const mainVideo = this.overlayElement?.querySelector('.milestone-video')
      try {
        playing.volume = 0
        playing.pause()
        playing.currentTime = 0
        // Remove src to prevent further events
        playing.removeAttribute('src')
        // Keep the element; the next clip assigns its source once.
        if (playing !== mainVideo && playing.parentNode) {
          playing.parentNode.removeChild(playing)
        }
      } catch (e) {
        window.logger.warn('Error during video cleanup:', e)
      } finally {
        this.currentVideo = null
      }
    }

    // Stop and clean up audio with error handling
    if (this.currentAudio) {
      try {
        this.currentAudio.volume = 0
        this.currentAudio.pause()
        this.currentAudio.currentTime = 0
      } catch (e) {
        window.logger.warn('Error during audio cleanup:', e)
      } finally {
        this.currentAudio = null
      }
    }


    // Play next video in queue with improved error handling
    if (this.videoQueue.length > 0) {
      const nextVideo = this.videoQueue.shift()
      setTimeout(() => {
        try {
          this.playMilestoneVideo(nextVideo.videoFile, nextVideo.audioFile, nextVideo.milestoneInfo)
        } catch (e) {
          console.error('Error playing next queued video:', e)
        }
      }, 500) // Small delay between videos
    }
  }

  /**
   * Check if video is currently playing
   */
  isVideoPlaying() {
    return this.isPlaying && !this.nativePresentation
  }

  /**
   * Get current video element for canvas rendering
   */
  getCurrentVideo() {
    return this.currentVideo
  }

  /**
   * Opacity used when the minimap paints the current milestone video.
   * Tracks audio fades; the native picture uses a 400ms CSS transition. Fully opaque in between.
   */
  getMilestoneVideoOpacity(now = performance.now()) {
    const video = this.currentVideo
    return computeMilestoneVideoOpacity(
      this.nativePresentation ? this.isPlaying : this.isVideoPlaying(),
      this.playbackStartedAt,
      now,
      video ? video.duration : NaN,
      video ? video.currentTime : NaN
    )
  }

  /**
   * Get video progress (0-1)
   */
  getVideoProgress() {
    if (!this.currentVideo || !this.currentVideo.duration) {
      return 0
    }
    return this.currentVideo.currentTime / this.currentVideo.duration
  }

  /**
   * Clear video queue
   */
  clearQueue() {
    this.videoQueue = []
  }

  /**
   * Destroy the overlay
   */
  destroy() {
    this.stopNarrationAudio()
    this.clearQueue()
    this.stopCurrentVideo(true)
    window.removeEventListener('pointerup', this.boundPortraitVideoTap, true)
    window.removeEventListener('resize', this.updatePresentation)
    this.layoutObserver.disconnect()
    this.minimapObserver?.disconnect()
    this.clearQueue()
    if (this.overlayElement && this.overlayElement.parentNode) {
      this.overlayElement.parentNode.removeChild(this.overlayElement)
    }
  }

  /**
   * The overall game volume controls both the companion MP3 and the embedded
   * track. The music-effects balance is intentionally independent.
   */
  rememberMilestoneMute() {
    const master = getMasterVolume()
    this.milestoneMasterVolume = master
    this.milestoneAudioMuted = master <= 0 || isHeadlessAudioMuted()
  }

  computeMilestoneVolume(fade) {
    return resolveMilestonePlaybackVolume(
      this.milestoneMasterVolume,
      1,
      1,
      this.milestoneAudioMuted,
      fade,
      MILESTONE_NARRATION_GAIN
    )
  }

  computeMilestoneVideoVolume(fade) {
    const gain = this.currentAudio ? MILESTONE_VIDEO_BED_GAIN : MILESTONE_NARRATION_GAIN
    return resolveMilestonePlaybackVolume(
      this.milestoneMasterVolume,
      1,
      1,
      this.milestoneAudioMuted,
      fade,
      gain
    )
  }

  /**
   * Fade milestone audio with the radar opacity. One rAF while a clip plays.
   * No per-frame objects. The narrator MP3 uses the voice level. The video
   * soundtrack uses the quieter bed while that MP3 is playing.
   */
  applyMilestoneAudioFade(opacity) {
    const fade = opacity > 0 ? (opacity < 1 ? opacity : 1) : 0
    this.lastAudioFade = fade
    if (this.currentAudio) this.currentAudio.volume = this.computeMilestoneVolume(fade)
    const video = this.currentVideo
    if (!video || this.embeddedUnmutePending || video.muted) return
    video.volume = this.computeMilestoneVideoVolume(fade)
  }

  startAudioFadeLoop() {
    if (this.audioFadeFrame) return
    this.audioFadeFrame = requestAnimationFrame(this.boundAudioFadeStep)
  }

  stopAudioFadeLoop() {
    if (!this.audioFadeFrame) return
    cancelAnimationFrame(this.audioFadeFrame)
    this.audioFadeFrame = 0
  }

  clearEmbeddedUnmuteGesture() {
    const retry = this.embeddedUnmuteRetry
    this.embeddedUnmuteRetry = null
    this.embeddedUnmutePending = false
    if (!retry || typeof window === 'undefined') return
    window.removeEventListener('pointerdown', retry, true)
    window.removeEventListener('keydown', retry, true)
  }

  armEmbeddedUnmuteGesture(video) {
    this.clearEmbeddedUnmuteGesture()
    if (!video || typeof window === 'undefined') return
    this.embeddedUnmutePending = true
    const retry = () => {
      window.removeEventListener('pointerdown', retry, true)
      window.removeEventListener('keydown', retry, true)
      if (this.embeddedUnmuteRetry === retry) this.embeddedUnmuteRetry = null
      if (!this.embeddedUnmutePending) return
      this.embeddedUnmutePending = false
      if (!this.isPlaying || this.currentVideo !== video) return
      this.rememberMilestoneMute()
      if (this.milestoneAudioMuted) return
      const volume = this.computeMilestoneVideoVolume(this.lastAudioFade > 0 ? this.lastAudioFade : 1)
      applyMilestoneVideoAudioState(video, false, volume)
      const pending = video.play()
      if (pending && typeof pending.catch === 'function') {
        pending.catch(error => {
          if (error?.name !== 'NotAllowedError') return
          if (!this.isPlaying || this.currentVideo !== video) return
          applyMilestoneVideoAudioState(video, true, 0)
          this.armEmbeddedUnmuteGesture(video)
        })
      }
    }
    this.embeddedUnmuteRetry = retry
    window.addEventListener('pointerdown', retry, true)
    window.addEventListener('keydown', retry, true)
  }

  stopNarrationAudio() {
    const audio = this.narrationAudio
    this.narrationAudio = null
    if (!audio) return
    try {
      audio.pause()
      audio.currentTime = 0
    } catch {
      // A detached narrator element can already be stopped.
    }
  }

  async playNarrationWithoutVideo(audioFile, milestoneInfo = {}) {
    const title = milestoneInfo?.title
    if (title) showNotification(title)
    this.stopNarrationAudio()
    if (!audioFile) return
    const audio = await this.loadCompanionAudio(audioFile)
    if (!audio) return
    this.narrationAudio = audio
    audio.volume = MILESTONE_NARRATION_GAIN * getMasterVolume()
    audio.play().catch(() => {
      if (this.narrationAudio === audio) this.narrationAudio = null
    })
  }

  loadCompanionAudio(audioFile) {
    const audioPaths = [
      milestoneAudioPublicPath(audioFile)
    ]
    const tryPath = (path) => new Promise((resolve, reject) => {
      const audio = new Audio()
      configureAudioElement(audio, path, window.location.origin)
      audio.preload = 'auto'
      let settled = false
      const finish = (handler, value) => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        audio.removeEventListener('canplaythrough', onLoad)
        audio.removeEventListener('error', onError)
        handler(value)
      }
      const timeout = setTimeout(() => {
        finish(reject, new Error(`Audio load timeout for ${path}`))
      }, 4000)
      const onLoad = () => finish(resolve, audio)
      const onError = (event) => finish(reject, event)
      audio.addEventListener('canplaythrough', onLoad, { once: true })
      audio.addEventListener('error', onError, { once: true })
      audio.src = path
      if (audio.error) {
        finish(reject, audio.error)
        return
      }
      audio.load()
    })

    return (async() => {
      for (const path of audioPaths) {
        try {
          return await tryPath(path)
        } catch (error) {
          window.logger.warn(`Failed to load audio from ${path}:`, error)
        }
      }
      return null
    })()
  }

  watchCompanionAudio(audio, audioFromPreload) {
    const startAudio = () => {
      if (!this.isPlaying || this.currentAudio !== audio || this.usesEmbeddedAudio) return
      audio.volume = this.computeMilestoneVolume(this.lastAudioFade)
      const pending = audio.play()
      if (!pending || typeof pending.catch !== 'function') return
      pending.catch(error => {
        window.logger.warn('Audio playback failed:', error)
        if (this.currentAudio !== audio) return
        this.switchToEmbeddedAudio()
      })
    }
    const onAudioError = () => {
      if (this.currentAudio !== audio) return
      this.switchToEmbeddedAudio()
    }
    audio.addEventListener('error', onAudioError, { once: true })
    if (!audioFromPreload || audio.readyState >= 2) {
      setTimeout(startAudio, 50)
      return
    }
    audio.addEventListener('canplay', () => setTimeout(startAudio, 50), { once: true })
  }

  switchToEmbeddedAudio() {
    const audio = this.currentAudio
    this.currentAudio = null
    this.usesEmbeddedAudio = true
    if (audio) {
      try {
        audio.volume = 0
        audio.pause()
      } catch (error) {
        window.logger.warn('Error stopping failed milestone MP3:', error)
      }
    }
    const video = this.currentVideo
    if (!video || !this.isPlaying) return
    if (video.dataset) video.dataset.milestoneAudio = 'embedded'
    this.embeddedUnmutePending = false
    const volume = this.computeMilestoneVolume(this.lastAudioFade > 0 ? this.lastAudioFade : 1)
    playMilestoneVideoWithAudioPolicy(video, false, volume, this.milestoneAudioMuted).then(playback => {
      if (!this.isPlaying || this.currentVideo !== video) return
      if (playback.blockedByAutoplay) this.armEmbeddedUnmuteGesture(video)
    }).catch(error => {
      window.logger.warn('Embedded milestone audio failed:', error)
    })
  }

  /**
   * Update the volume of current audio to match master volume
   */
  updateAudioVolume() {
    if (this.narrationAudio) {
      this.narrationAudio.volume = MILESTONE_NARRATION_GAIN * getMasterVolume()
    }
    this.rememberMilestoneMute()
    if (!this.isPlaying) return
    const video = this.currentVideo
    if (video && !this.embeddedUnmutePending) {
      if (this.milestoneAudioMuted) {
        applyMilestoneVideoAudioState(video, true, 0)
      } else if (video.muted) {
        applyMilestoneVideoAudioState(video, false, this.computeMilestoneVideoVolume(this.lastAudioFade))
      }
    }
    this.applyMilestoneAudioFade(this.lastAudioFade)
  }
}

// Create global instance
export const videoOverlay = new VideoOverlay()

/**
 * Convenience function for playing milestone videos by base filename
 */
export function playMilestoneVideo(videoFile, audioFile, milestoneInfo) {
  return videoOverlay.playMilestoneVideo(videoFile, audioFile, milestoneInfo)
}

/**
 * Convenience function for playing video and audio in sync by base filename
 * @param {string} baseFilename - The base filename without extension (e.g., 'tank_over_crystals')
 * @param {object} options - Optional settings for the video playback.
 *   `embeddedAudio: true` forces the mp4's own audio with no companion MP3.
 */
export function playSyncedVideoAudio(baseFilename, options = {}) {
  const videoFile = `${baseFilename}.mp4`
  // Embedded-audio clips have no companion MP3. Passing null makes the overlay
  // play the mp4's own track and skips the MP3 request entirely.
  const audioFile = milestoneClipIsEmbeddedAudioOnly(baseFilename, options.embeddedAudio)
    ? null
    : `${baseFilename}.mp3`

  const milestoneInfo = {
    title: options.title || 'Video Playback',
    description: options.description || '',
    priority: options.priority || 'medium'
  }

  return videoOverlay.playMilestoneVideo(videoFile, audioFile, milestoneInfo)
}

/**
 * Update video audio volume to match current master volume
 * Can be called externally when master volume changes
 */
export function updateVideoAudioVolume() {
  videoOverlay.updateAudioVolume()
}

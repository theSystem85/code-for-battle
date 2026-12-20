import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { MilestoneSystem } from '../../src/game/milestoneSystem.js'
import {
  PENDING_MILESTONE_VIDEOS,
  milestoneAudioPublicPath,
  milestoneMediaErrorIsUnsupported,
  milestoneMediaFailureIsUnsupported,
  milestoneResponseStatus,
  milestoneVideoIsPending,
  milestoneVideoPublicPath
} from '../../src/ui/milestoneVideoAssets.js'

const VIDEO_DIR = path.join(process.cwd(), 'public', 'video')

function referencedBases() {
  const system = new MilestoneSystem()
  return [...new Set(Object.values(system.milestoneConfig)
    .map(entry => entry.videoFilename)
    .filter(Boolean))]
}

describe('milestone video assets', () => {
  it('[U07482] serves every referenced milestone video from public/video', () => {
    const missing = referencedBases().filter(base => !existsSync(path.join(VIDEO_DIR, `${base}.mp4`)))
    expect(missing).toEqual([])
  })

  it('[U07483] does not request milestone videos that are intentionally not generated yet', () => {
    const referenced = new Set(referencedBases())
    for (const base of PENDING_MILESTONE_VIDEOS) {
      expect(referenced.has(base)).toBe(false)
      expect(existsSync(path.join(VIDEO_DIR, `${base}.mp4`))).toBe(false)
      expect(milestoneVideoIsPending(base)).toBe(true)
    }
    for (const base of referencedBases()) {
      expect(milestoneVideoIsPending(base)).toBe(false)
      expect(milestoneVideoPublicPath(base)).toBe(`/video/${base}.mp4`)
    }
  })

  it('[U07484] keeps every shipped public/video mp4 either referenced or archived', () => {
    const referenced = new Set(referencedBases())
    const extras = readdirSync(VIDEO_DIR)
      .filter(name => name.endsWith('.mp4') && !referenced.has(name.replace(/\.mp4$/i, '')))
    expect(extras).toEqual([])
  })

  it('[U07485] treats a served clip that the browser cannot decode as unsupported, not missing', () => {
    expect(milestoneMediaFailureIsUnsupported(200)).toBe(true)
    expect(milestoneMediaFailureIsUnsupported(206)).toBe(true)
    expect(milestoneMediaFailureIsUnsupported(404)).toBe(false)
    expect(milestoneMediaFailureIsUnsupported(0)).toBe(false)
    expect(milestoneMediaErrorIsUnsupported({ message: 'PipelineStatus::DEMUXER_ERROR_NO_SUPPORTED_STREAMS: FFmpegDemuxer: no supported streams' })).toBe(true)
    expect(milestoneMediaErrorIsUnsupported({ message: 'MEDIA_ELEMENT_ERROR: Format error' })).toBe(false)
    expect(milestoneMediaErrorIsUnsupported(null)).toBe(false)
    expect(milestoneResponseStatus('/video/tank_over_crystals.mp4', [
      { name: '/video/tank_over_crystals.mp4', responseStatus: 200 }
    ])).toBe(200)
    expect(milestoneResponseStatus('/video/first_f22.mp4', [
      { name: 'http://localhost:5173/video/first_f22.mp4', responseStatus: 0 },
      { name: 'http://localhost:5173/video/first_f22.mp4', responseStatus: 206 }
    ])).toBe(206)
    expect(milestoneResponseStatus('http://localhost:5173/video/missing.mp4', [
      { name: 'http://localhost:5173/video/missing.mp4', responseStatus: 0 },
      { name: 'http://localhost:5173/video/missing.mp4', responseStatus: 404 }
    ])).toBe(404)
    expect(milestoneAudioPublicPath('first_tank.mp3')).toBe('/video/first_tank.mp3')
  })
})

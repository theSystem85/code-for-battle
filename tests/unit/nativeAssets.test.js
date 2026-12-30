import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { generateNativeLauncherIcons, nativeFontAssetsPlugin, nativeFontCss } from '../../scripts/native-assets.mjs'

describe('native asset packaging', () => {
  it('[U98420] emits all four local Rajdhani faces and OFL license for the native build', () => {
    const assets = []
    nativeFontAssetsPlugin().generateBundle.call({ emitFile: asset => assets.push(asset) })
    expect(assets).toHaveLength(13)
    for (const weight of [400, 500, 600, 700]) {
      expect(nativeFontCss).toContain(`font-weight: ${weight};`)
      for (const subset of ['devanagari', 'latin-ext', 'latin']) {
        const path = `native-fonts/Rajdhani-${weight}-${subset}.woff2`
        expect(nativeFontCss).toContain(`/${path}`)
        expect(assets.find(asset => asset.fileName === path).source.subarray(0, 4).toString()).toBe('wOF2')
      }
    }
    expect(assets.find(asset => asset.fileName === 'native-fonts/OFL.txt').source.toString()).toContain('SIL Open Font License')
  })

  it('[U98421] generates CFB launcher art from the favicon in iOS and Android slots', async() => {
    const root = await mkdtemp(join(tmpdir(), 'cfb-native-assets-'))
    try {
      await mkdir(join(root, 'public'))
      await copyFile('public/favicon-512x512.png', join(root, 'public/favicon-512x512.png'))
      await generateNativeLauncherIcons(root)
      const ios = sharp(join(root, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'))
      expect(await ios.metadata()).toMatchObject({ width: 1024, height: 1024, hasAlpha: false })
      const sourceScaled = await sharp('public/favicon-512x512.png').resize(1024, 1024, { fit: 'cover' }).removeAlpha().raw().toBuffer()
      expect(await ios.raw().toBuffer()).toEqual(sourceScaled)
      for (const [density, legacy, adaptive] of [['mdpi', 48, 108], ['hdpi', 72, 162], ['xhdpi', 96, 216], ['xxhdpi', 144, 324], ['xxxhdpi', 192, 432]]) {
        const path = join(root, 'android/app/src/main/res', `mipmap-${density}`)
        expect(await sharp(join(path, 'ic_launcher.png')).metadata()).toMatchObject({ width: legacy, height: legacy })
        expect(await sharp(join(path, 'ic_launcher_round.png')).metadata()).toMatchObject({ width: legacy, height: legacy, hasAlpha: true })
        expect(await sharp(join(path, 'ic_launcher_foreground.png')).metadata()).toMatchObject({ width: adaptive, height: adaptive })
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

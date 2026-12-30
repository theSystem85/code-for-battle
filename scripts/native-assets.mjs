import process from 'node:process'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import sharp from 'sharp'

const fontWeights = [400, 500, 600, 700]
const fontSubsets = ['devanagari', 'latin-ext', 'latin']
const fontDirectory = 'native-assets/fonts'
export const nativeFontCss = readFileSync(resolve(fontDirectory, 'rajdhani.css'), 'utf8')

// Native-only Vite output: the web/PWA keeps its existing Google Fonts setup.
export function nativeFontAssetsPlugin(root = process.cwd()) {
  return {
    name: 'native-font-assets',
    generateBundle() {
      for (const name of [...fontWeights.flatMap(weight => fontSubsets.map(subset => `Rajdhani-${weight}-${subset}.woff2`)), 'OFL.txt']) {
        this.emitFile({ type: 'asset', fileName: `native-fonts/${name}`, source: readFileSync(resolve(root, fontDirectory, name)) })
      }
    }
  }
}

// Generate exactly the native launcher slots from the existing CFB favicon.
// This also replaces old Capacitor placeholder icons in checkouts already synced.
export async function generateNativeLauncherIcons(root = process.cwd()) {
  const source = resolve(root, 'public/favicon-512x512.png')
  async function render(path, size, round = false) {
    const destination = resolve(root, path)
    await mkdir(dirname(destination), { recursive: true })
    let image = sharp(source).resize(size, size, { fit: 'cover' })
    if (round) {
      const mask = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/></svg>`)
      image = image.ensureAlpha().composite([{ input: mask, blend: 'dest-in' }])
    } else {
      image = image.removeAlpha()
    }
    await image.png().toFile(destination)
  }
  await render('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', 1024)
  for (const [density, legacy, adaptive] of [['mdpi', 48, 108], ['hdpi', 72, 162], ['xhdpi', 96, 216], ['xxhdpi', 144, 324], ['xxxhdpi', 192, 432]]) {
    const path = `android/app/src/main/res/mipmap-${density}`
    await render(`${path}/ic_launcher.png`, legacy)
    await render(`${path}/ic_launcher_round.png`, legacy, true)
    await render(`${path}/ic_launcher_foreground.png`, adaptive)
  }
}

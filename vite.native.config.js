import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { devReleaseHistoryPlugin } from './scripts/dev-release-history.mjs'
import { devTestScenariosPlugin } from './scripts/dev-test-scenarios.mjs'
import { defineConfig } from 'vite'
import { versionDefines } from './scripts/versioning.mjs'
import { nativeFontAssetsPlugin, nativeFontCss } from './scripts/native-assets.mjs'
import { manualTechTreePlugin } from './scripts/manual-tech-tree.mjs'
import capacitor from './capacitor.config.json' with { type: 'json' }

// Deliberately independent of Netlify, deploy history, .env, PWA and legal config.
export default defineConfig({
  envDir: false,
  envPrefix: [],
  define: {
    ...versionDefines(process.cwd()),
    'import.meta.env.CFB_BUNDLED': 'true',
    __LIVE_UPDATE__: 'false',
    __CFB_DEV_LICENSED_MEDIA__: 'false',
    __CFB_DEV_LICENSED_PERK__: 'false',
    __TODO_REVISIONS__: '{}'
  },
  build: { outDir: capacitor.webDir, emptyOutDir: true },
  plugins: [
    devReleaseHistoryPlugin(),
    devTestScenariosPlugin({ root: process.cwd(), enabled: false }),
    manualTechTreePlugin(),
    nativeFontAssetsPlugin(),
    {
      name: 'bundled-game-shell',
      // Keep native builds independent of the web prebuild's tracked version file.
      load(id) {
        if (id !== resolve('src/version.json')) return null
        const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
        return JSON.stringify({ commit, message: 'Bundled single-player', builtAt: new Date().toISOString() })
      },
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return html
            .replace(/^.*(?:fonts\.googleapis\.com|fonts\.gstatic\.com|rel="manifest").*$/gm, '')
            .replace('<head>', `<head>
              <meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'">
              <style>
                ${nativeFontCss}
                #offlineModeButton, #offlineCacheSettings, #multiplayerSettings,
                .sidebar-legal-links, #sidebarLandingLink { display: none !important }
              </style>`)
        }
      }
    }
  ]
})

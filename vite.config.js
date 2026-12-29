import { existsSync, mkdirSync, renameSync, rmSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { LANDING_BUILD_MOVES, rewriteLandingUrl } from './src/landing/routes.js'
import { offlineAssetManifestPlugin } from './src/pwa/offlineAssetManifestPlugin.js'
import {
  PRECACHE_GLOB_IGNORES,
  PRECACHE_GLOB_PATTERNS,
  PRECACHE_MAX_FILE_BYTES
} from './src/pwa/precachePolicy.js'
import { computeAppVersion, versionDefines } from './scripts/versioning.mjs'
import { isLiveUpdateBuild, liveUpdateBuildInfoPlugin, readReleaseEntries } from './scripts/liveUpdateBuildInfo.mjs'
import { todoBuildRevisions, todoDevPlugin } from './scripts/todo-vite.mjs'
import { isLicensedMediaBuild, isLicensedPerkBuild } from './src/audio/licensedDevMedia.js'
import { GAME_STATE_SCHEMA_VERSION } from './src/gameStateSchema.js'

import { devReleaseHistoryPlugin, prepareDevReleaseHistory } from './scripts/dev-release-history.mjs'
import { devTestScenariosPlugin, isDevScenarioBuild } from './scripts/dev-test-scenarios.mjs'
import { manualTechTreePlugin } from './scripts/manual-tech-tree.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
// Live updates (src/pwa/liveUpdate.js) run only on the dev branch deploy or
// with CFB_LIVE_UPDATE=1. Production and deploy previews never enable them.
const LIVE_UPDATE = isLiveUpdateBuild()
const RELEASE_VERSION = computeAppVersion(__dirname).version
const DEV_RELEASE_HISTORY = await prepareDevReleaseHistory({
  version: RELEASE_VERSION,
  commit: process.env.COMMIT_REF || 'unknown',
  releases: readReleaseEntries(__dirname, RELEASE_VERSION)
}, process.env, fetch, __dirname)
const LEGAL_ENTRY_DIR = resolve(__dirname, 'src/legal')
const LEGAL_OUTPUT_FILES = [
  'impressum.html',
  'imprint.html',
  'datenschutz.html',
  'privacy.html',
  'kontakt.html',
  'contact.html',
  'kontakt-erfolg.html',
  'contact-success.html'
]
const LEGAL_ROUTE_REWRITES = {
  '/impressum': '/src/legal/impressum.html',
  '/imprint': '/src/legal/imprint.html',
  '/datenschutz': '/src/legal/datenschutz.html',
  '/privacy': '/src/legal/privacy.html',
  '/kontakt': '/src/legal/kontakt.html',
  '/contact': '/src/legal/contact.html',
  '/kontakt-erfolg': '/src/legal/kontakt-erfolg.html',
  '/contact-success': '/src/legal/contact-success.html'
}

function getRewrittenLegalUrl(url = '') {
  const [pathname, suffix = ''] = url.split(/(?=[?#])/, 2)
  const normalizedPath = pathname.length > 1 && pathname.endsWith('/')
    ? pathname.slice(0, -1)
    : pathname
  const target = LEGAL_ROUTE_REWRITES[normalizedPath]
  return target ? `${target}${suffix}` : null
}

function rewriteStaticPageUrl(url = '', mode = 'dev') {
  if (/^\/sse\/?(?:[?#]|$)/.test(url)) return url.replace(/^\/sse\/?/, '/sse.html')
  if (mode === 'preview') {
    return rewriteLandingUrl(url, 'preview')
  }
  return getRewrittenLegalUrl(url) || rewriteLandingUrl(url, 'dev')
}

function attachStaticPageRoutes(server, mode) {
  server.middlewares.use((req, _res, next) => {
    const rewrittenUrl = rewriteStaticPageUrl(req.url, mode)
    if (rewrittenUrl) {
      req.url = rewrittenUrl
    }
    next()
  })
}

const legalRoutePlugin = {
  name: 'legal-route-rewrite',
  configureServer(server) {
    attachStaticPageRoutes(server, 'dev')
  },
  configurePreviewServer(server) {
    attachStaticPageRoutes(server, 'preview')
  },
  closeBundle() {
    const distDir = resolve(__dirname, 'dist')
    const distLegalDir = resolve(distDir, 'src/legal')

    if (existsSync(distLegalDir)) {
      for (const fileName of LEGAL_OUTPUT_FILES) {
        const sourcePath = resolve(distLegalDir, fileName)
        const targetPath = resolve(distDir, fileName)

        if (existsSync(sourcePath)) {
          renameSync(sourcePath, targetPath)
        }
      }
    }

    for (const [fromRel, toRel] of LANDING_BUILD_MOVES) {
      const sourcePath = resolve(distDir, fromRel)
      const targetPath = resolve(distDir, toRel)
      if (!existsSync(sourcePath)) continue
      mkdirSync(dirname(targetPath), { recursive: true })
      renameSync(sourcePath, targetPath)
    }

    rmSync(resolve(distDir, 'src'), { recursive: true, force: true })
  }
}

export default defineConfig({
  appType: 'mpa',
  // APP_VERSION is computed here from package.json plus the unreleased
  // release-note entries (see scripts/versioning.mjs). Nothing in src/ holds a
  // hand-edited version number.
  define: {
    ...versionDefines(__dirname),
    __FEATURE_DEMOS__: JSON.stringify(isDevScenarioBuild()),
    __LIVE_UPDATE__: JSON.stringify(LIVE_UPDATE),
    __CFB_DEV_LICENSED_MEDIA__: JSON.stringify(isLicensedMediaBuild(process.env)),
    __CFB_DEV_LICENSED_PERK__: JSON.stringify(isLicensedPerkBuild(process.env)),
    __TODO_REVISIONS__: JSON.stringify(todoBuildRevisions(__dirname, LIVE_UPDATE))
  },
  plugins: [
    devReleaseHistoryPlugin(DEV_RELEASE_HISTORY),
    devTestScenariosPlugin({ root: __dirname, enabled: isDevScenarioBuild() }),
    {
      name: 'preload-game-entry',
      apply: 'build',
      transformIndexHtml(html, { filename, bundle }) {
        if (filename !== resolve(__dirname, 'index.html')) return
        // Fetch and compile during preflight. Only startup.js may execute the game.
        const entry = Object.values(bundle).find(chunk =>
          chunk.type === 'chunk' && chunk.moduleIds.includes(resolve(__dirname, 'src/main.js')))
        if (!entry) throw new Error('Missing production game bundle')
        return [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: '/' + entry.fileName }, injectTo: 'head' }]
      }
    },
    legalRoutePlugin,
    manualTechTreePlugin(),
    todoDevPlugin(__dirname),
    liveUpdateBuildInfoPlugin({ root: __dirname, version: RELEASE_VERSION, devReleaseHistory: DEV_RELEASE_HISTORY, enabled: LIVE_UPDATE, stateSchemaVersion: GAME_STATE_SCHEMA_VERSION }),
    offlineAssetManifestPlugin(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/pwa',
      filename: 'sw.js',
      injectRegister: false,
      manifest: false,
      registerType: 'prompt',
      injectManifest: {
        maximumFileSizeToCacheInBytes: PRECACHE_MAX_FILE_BYTES,
        globPatterns: [...PRECACHE_GLOB_PATTERNS],
        globIgnores: [...PRECACHE_GLOB_IGNORES]
      },
      integration: {
        closeBundleOrder: 'post'
      },
      devOptions: {
        enabled: false
      }
    })
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        sse: resolve(__dirname, 'sse.html'),
        impressum: resolve(LEGAL_ENTRY_DIR, 'impressum.html'),
        imprint: resolve(LEGAL_ENTRY_DIR, 'imprint.html'),
        datenschutz: resolve(LEGAL_ENTRY_DIR, 'datenschutz.html'),
        privacy: resolve(LEGAL_ENTRY_DIR, 'privacy.html'),
        kontakt: resolve(LEGAL_ENTRY_DIR, 'kontakt.html'),
        contact: resolve(LEGAL_ENTRY_DIR, 'contact.html'),
        kontaktSuccess: resolve(LEGAL_ENTRY_DIR, 'kontakt-erfolg.html'),
        contactSuccess: resolve(LEGAL_ENTRY_DIR, 'contact-success.html'),
        landingEn: resolve(__dirname, 'src/landing/en.html'),
        landingDe: resolve(__dirname, 'src/landing/de.html'),
        landing: resolve(__dirname, 'src/landing/index.html')
      }
    }
  }
})

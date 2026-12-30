import process from 'node:process'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { generateNativeLauncherIcons } from './native-assets.mjs'

// Restore only missing binary template files. Never overwrite native customizations.
for (const platform of ['android', 'ios']) {
  const name = platform === 'ios' ? 'ios-spm' : platform
  const archive = `node_modules/@capacitor/cli/assets/${name}-template.tar.gz`
  const paths = execFileSync('tar', ['tf', archive], { encoding: 'utf8' }).split('\n')
    .filter(path => (path.endsWith('.png') || path === 'gradle/wrapper/gradle-wrapper.jar') &&
      !existsSync(`${platform}/${path}`))
  if (paths.length) execFileSync('tar', ['xf', archive, '-C', platform, ...paths])
}
await generateNativeLauncherIcons()
execFileSync('cap', ['sync'], { stdio: 'inherit', env: { ...process.env, CI: '1' } })

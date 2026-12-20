export async function launchMultiplayerRoleBrowser(browserType, role, bounds, {
  env = process.env,
  platform = process.platform,
  logStep = () => {}
} = {}) {
  // Nightly explicitly selects the headless variant; keep manual desktop QA headed.
  const headless = env.PLAYWRIGHT_MULTIPLAYER_MODE === 'headless'
  const enableGpu = !headless && env.PLAYWRIGHT_FORCE_GPU !== '0'
  const channel = env.PLAYWRIGHT_BROWSER_CHANNEL || ''
  const executablePath = env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || ''
  const args = [
    `--window-position=${bounds.left},${bounds.top}`,
    `--window-size=${bounds.width},${bounds.height}`,
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--no-first-run',
    '--no-default-browser-check'
  ]

  if (enableGpu) {
    args.push('--enable-gpu-rasterization', '--enable-zero-copy', '--ignore-gpu-blocklist',
      '--enable-accelerated-2d-canvas', '--enable-accelerated-video-decode', '--enable-webgl')
    if (platform === 'darwin') args.push('--use-angle=metal')
  }
  if (env.PLAYWRIGHT_UNCAPPED_RENDERING === '1') args.push('--disable-frame-rate-limit', '--disable-gpu-vsync')

  const launch = async useChannel => {
    const options = { headless, args }
    if (enableGpu) options.ignoreDefaultArgs = ['--disable-gpu']
    if (useChannel) options.channel = channel
    else if (executablePath) options.executablePath = executablePath
    return browserType.launch(options)
  }

  try {
    const browser = await launch(Boolean(channel))
    if (channel) logStep(`${role}: launched using browser channel ${channel}`)
    return { browser, headless }
  } catch (preferredError) {
    if (!channel) throw new Error(`${role}: browser launch failed: ${preferredError.message}`, { cause: preferredError })
    try {
      const browser = await launch(false)
      logStep(`${role}: falling back to bundled Chromium launch`)
      return { browser, headless }
    } catch (fallbackError) {
      throw new AggregateError([preferredError, fallbackError],
        `${role}: browser launch failed using ${channel} and bundled Chromium: ${fallbackError.message}`)
    }
  }
}

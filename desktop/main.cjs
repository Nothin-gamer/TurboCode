const path = require('node:path')

const { app, BrowserWindow, Menu, shell } = require('electron')

const APP_URL = 'https://turbocode.com/app'
const APP_ID = 'com.turbocode.desktop'
const APP_TITLE = 'TurboCode'
const SMOKE_TEST = process.argv.includes('--smoke-test')

const iconPath = app.isPackaged
  ? path.join(process.resourcesPath, 'icon.ico')
  : path.join(__dirname, '..', 'assets', 'turbocode-icon.ico')

let mainWindow = null

function buildOfflinePage() {
  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${APP_TITLE}</title>
    <style>
      html, body { height: 100%; margin: 0; background: #0b0b0d; color: #e8e8ea; }
      body { display: grid; place-items: center; font: 15px/1.55 system-ui, sans-serif; }
      div { max-width: 420px; padding: 24px; text-align: center; }
      h1 { font-size: 20px; margin: 0 0 8px; }
      p { margin: 0; color: #9a9aa2; }
    </style>
  </head>
  <body>
    <div>
      <h1>${APP_TITLE} couldn't load</h1>
      <p>Check your internet connection, then reopen ${APP_TITLE}.</p>
    </div>
  </body>
</html>`
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html)
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0b0d',
    title: APP_TITLE,
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  })

  // Keep the app name in the taskbar instead of whatever the page sets.
  mainWindow.on('page-title-updated', (event) => {
    event.preventDefault()
    mainWindow.setTitle(APP_TITLE)
  })

  mainWindow.once('ready-to-show', () => {
    if (!SMOKE_TEST) mainWindow.show()
  })

  // Links that belong to TurboCode stay in the app; anything else opens in the
  // user's browser so the signed-in session is never exposed to a popup.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://turbocode.com/')) {
      return { action: 'allow' }
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  let awaitingOfflinePage = false

  mainWindow.webContents.on(
    'did-fail-load',
    (_event, _code, _description, _url, isMainFrame) => {
      if (!isMainFrame) return
      awaitingOfflinePage = true
      void mainWindow.loadURL(buildOfflinePage())
    },
  )

  if (SMOKE_TEST) {
    let settled = false
    const settle = (message, code) => {
      if (settled) return
      settled = true
      console.log(message)
      app.exit(code)
    }

    const timer = setTimeout(() => {
      settle('smoke: timed out waiting for the app to load', 1)
    }, 45000)

    mainWindow.webContents.on('did-finish-load', () => {
      clearTimeout(timer)
      const url = mainWindow.webContents.getURL()
      if (awaitingOfflinePage && !url.startsWith('data:')) return
      settle(
        awaitingOfflinePage
          ? 'smoke: offline fallback rendered'
          : `smoke: loaded ${url}`,
        0,
      )
    })
  }

  mainWindow.loadURL(APP_URL).catch((error) => {
    console.error('window: load failed:', error.message)
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

if (SMOKE_TEST) {
  app.whenReady().then(createWindow)
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.setAppUserModelId(APP_ID)

  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

import path from 'node:path'

import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'

import { HarnessHost } from './harness/host'
import type {
  AddConnectionInput,
  HarnessEvent,
  RunTurnInput,
} from './harness/protocol'

/**
 * Application entry.
 *
 * The window is a view onto a harness that runs here, in this process. Nothing
 * is fetched to render the interface and nothing runs behind the user's back:
 * the only network traffic a session produces is the model request they asked
 * for, to the endpoint they configured.
 */

const isSmokeTest = process.argv.includes('--smoke-test')

let mainWindow: BrowserWindow | null = null
let host: HarnessHost

const emitToWindow = (event: HarnessEvent) => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  try {
    mainWindow.webContents.send('harness:event', event)
  } catch {
    // A window closing mid-turn is not an application error.
  }
}

const requireString = (value: unknown, label: string): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} is required.`)
  }
  return value
}

const createWindow = (): BrowserWindow => {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 880,
    minHeight: 600,
    show: !isSmokeTest,
    backgroundColor: '#0b0d10',
    title: 'TurboCode',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  void window.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  return window
}

const registerHandlers = () => {
  ipcMain.handle('connections:list', () => host.listConnections())

  ipcMain.handle('connections:add', (_event, raw: AddConnectionInput) => {
    const input = raw ?? ({} as AddConnectionInput)
    const provider = input.provider
    if (provider !== 'openrouter' && provider !== 'openai-compatible') {
      throw new Error('That provider is not supported.')
    }
    return host.addConnection({
      name: requireString(input.name, 'A name'),
      provider,
      model: requireString(input.model, 'A model'),
      baseUrl: input.baseUrl?.trim() || undefined,
      apiKey: requireString(input.apiKey, 'An API key'),
      contextWindow: input.contextWindow,
      maxOutputTokens: input.maxOutputTokens,
    })
  })

  ipcMain.handle('connections:remove', (_event, raw: { id: string; revision: number }) =>
    host.removeConnection({
      id: requireString(raw?.id, 'A connection'),
      revision: Number(raw?.revision),
    }),
  )

  ipcMain.handle('connections:validate', (_event, raw: { id: string; revision: number }) =>
    host.validateConnection({
      id: requireString(raw?.id, 'A connection'),
      revision: Number(raw?.revision),
    }),
  )

  ipcMain.handle('threads:list', () => host.listThreads())
  ipcMain.handle('threads:load', (_event, raw: { threadId: string }) =>
    host.loadThread({ threadId: requireString(raw?.threadId, 'A conversation') }),
  )
  ipcMain.handle('threads:rename', (_event, raw: { threadId: string; title: string }) =>
    host.renameThread({
      threadId: requireString(raw?.threadId, 'A conversation'),
      title: requireString(raw?.title, 'A title'),
    }),
  )
  ipcMain.handle('threads:remove', (_event, raw: { threadId: string }) =>
    host.removeThread({ threadId: requireString(raw?.threadId, 'A conversation') }),
  )

  ipcMain.handle('harness:run', (_event, raw: RunTurnInput) => {
    const input = raw ?? ({} as RunTurnInput)
    return host.runTurn({
      threadId: input.threadId,
      prompt: requireString(input.prompt, 'A prompt'),
      connectionId: requireString(input.connectionId, 'A provider connection'),
      cwd: requireString(input.cwd, 'A working folder'),
      allowConnectionChange: input.allowConnectionChange,
    })
  })

  ipcMain.handle('harness:abort', (_event, threadId: string) => {
    host.stop(requireString(threadId, 'A conversation'))
  })

  ipcMain.handle('app:choose-directory', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose the folder to work in',
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
}

if (!isSmokeTest && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  void app.whenReady().then(() => {
    host = new HarnessHost({
      dataDir: app.getPath('userData'),
      emit: emitToWindow,
    })
    registerHandlers()

    mainWindow = createWindow()
    mainWindow.on('closed', () => {
      mainWindow = null
    })

    app.on('activate', () => {
      if (!mainWindow) mainWindow = createWindow()
    })

    if (isSmokeTest) {
      const fail = setTimeout(() => app.exit(1), 20_000)
      mainWindow.webContents.once('did-finish-load', () => {
        clearTimeout(fail)
        // One paint, then a clean exit: a pass means the window, the preload
        // bridge and the interface all came up.
        setTimeout(() => app.exit(0), 600)
      })
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}

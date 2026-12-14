import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readFile, writeFile } from 'fs/promises'
import { join } from 'path'

// Keep the userData folder stable between dev and the packaged app, so the
// template library is the same in both.
app.setName('Pixel Art Studio')

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 980,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#080b14',
    title: 'Pixel Art Studio',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  // Open external links in the system browser instead of a new Electron window.
  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

ipcMain.handle(
  'dialog:savePng',
  async (_event, dataUrl: string, defaultName: string): Promise<{ saved: boolean; filePath?: string }> => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Guardar Pixel Art',
      defaultPath: defaultName,
      filters: [{ name: 'Imagen PNG', extensions: ['png'] }]
    })

    if (canceled || !filePath) {
      return { saved: false }
    }

    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '')
    await writeFile(filePath, Buffer.from(base64, 'base64'))
    return { saved: true, filePath }
  }
)

// ---------- Reusable templates (planillas) ----------

function templatesPath(): string {
  return join(app.getPath('userData'), 'templates.json')
}

ipcMain.handle('templates:load', async (): Promise<unknown[]> => {
  try {
    const raw = await readFile(templatesPath(), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    // No file yet (or unreadable): start with an empty library.
    return []
  }
})

ipcMain.handle(
  'templates:save',
  async (_event, templates: unknown): Promise<{ saved: boolean }> => {
    const list = Array.isArray(templates) ? templates : []
    await writeFile(templatesPath(), JSON.stringify(list), 'utf8')
    return { saved: true }
  }
)

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

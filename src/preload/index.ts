import { contextBridge, ipcRenderer } from 'electron'

// The renderer uses browser APIs (Canvas, File input) for the editor itself. The
// only native capability we expose is a real "Save as..." dialog for PNG export.
contextBridge.exposeInMainWorld('appInfo', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  }
})

contextBridge.exposeInMainWorld('electronAPI', {
  savePng: (dataUrl: string, defaultName: string): Promise<{ saved: boolean; filePath?: string }> =>
    ipcRenderer.invoke('dialog:savePng', dataUrl, defaultName)
})

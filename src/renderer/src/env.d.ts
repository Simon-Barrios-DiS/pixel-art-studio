import type { SavedTemplate } from './lib/templates'

export {}

declare global {
  interface SavePngResult {
    saved: boolean
    filePath?: string
  }

  interface Window {
    appInfo?: {
      platform: string
      versions: { electron: string; chrome: string; node: string }
    }
    electronAPI?: {
      savePng: (dataUrl: string, defaultName: string) => Promise<SavePngResult>
      loadTemplates: () => Promise<SavedTemplate[]>
      saveTemplates: (templates: SavedTemplate[]) => Promise<{ saved: boolean }>
    }
  }
}

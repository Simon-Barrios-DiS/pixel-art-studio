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
    }
  }
}

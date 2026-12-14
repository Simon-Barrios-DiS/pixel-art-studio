export interface SavedTemplate {
  id: string
  name: string
  cols: number
  rows: number
  /** Palette the template was drawn with, so colors can be remapped later. */
  palette: string[]
  /** Inner-region cells only (margin excluded), row-major, -1 = empty. */
  cells: number[]
  createdAt: number
}

const FALLBACK_KEY = 'pixel-art-studio.templates.v1'

function isValidTemplate(value: unknown): value is SavedTemplate {
  if (!value || typeof value !== 'object') return false
  const t = value as Partial<SavedTemplate>
  return (
    typeof t.id === 'string' &&
    typeof t.name === 'string' &&
    typeof t.createdAt === 'number' &&
    Number.isInteger(t.cols) &&
    (t.cols as number) > 0 &&
    Number.isInteger(t.rows) &&
    (t.rows as number) > 0 &&
    Array.isArray(t.palette) &&
    t.palette.every((hex) => typeof hex === 'string') &&
    Array.isArray(t.cells) &&
    (t.cells as unknown[]).every((cell) => typeof cell === 'number')
  )
}

/**
 * Reads the template library from the native templates.json file (Electron),
 * falling back to localStorage when the native bridge is unavailable.
 */
export async function loadTemplates(): Promise<SavedTemplate[]> {
  try {
    if (window.electronAPI?.loadTemplates) {
      const list = await window.electronAPI.loadTemplates()
      if (Array.isArray(list)) return list.filter(isValidTemplate)
    }
  } catch {
    // Fall back to localStorage.
  }

  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isValidTemplate) : []
  } catch {
    return []
  }
}

/** Persists the whole library. Returns false if nothing could be written. */
export async function persistTemplates(templates: SavedTemplate[]): Promise<boolean> {
  try {
    if (window.electronAPI?.saveTemplates) {
      const result = await window.electronAPI.saveTemplates(templates)
      if (result?.saved) return true
    }
  } catch {
    // Fall back to localStorage.
  }

  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(templates))
    return true
  } catch {
    return false
  }
}

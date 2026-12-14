import React, { useEffect, useReducer, useRef, useState } from 'react'
import PhotoPanel from './components/PhotoPanel'
import PixelCanvas, { type Tool } from './components/PixelCanvas'
import {
  hexToRgb,
  labDistanceSq,
  rgbToHex,
  rgbToLab,
  sortPalette,
  sortPaletteByHex
} from './lib/color'
import {
  autoFillFromImage,
  createGrid,
  EMPTY,
  floodFill,
  gridsEqual,
  liftSelection,
  rebuildSurface,
  shiftGrid,
  stampFloating,
  type Floating,
  type PasteMode,
  type SelectShape
} from './lib/grid'
import { imageDataFromImage, loadImageFromFile } from './lib/image'
import { extractPalette } from './lib/quantize'
import { loadTemplates, persistTemplates, type SavedTemplate } from './lib/templates'

const DEFAULT_PALETTE = [
  '#1a1c2c',
  '#5d275d',
  '#b13e53',
  '#ef7d57',
  '#ffcd75',
  '#a7f070',
  '#38b764',
  '#257179',
  '#29366f',
  '#3b5dc9',
  '#41a6f6',
  '#73eff7',
  '#f4f4f4',
  '#94b0c2',
  '#566c86',
  '#333c57'
]

const INIT_COLS = 32
const INIT_ROWS = 32
const INIT_MARGIN = 2
const MIN_DIM = 4
const MAX_DIM = 128
const MAX_MARGIN = 12
const PALETTE_SIZE = 16
const SECTION_CELLS = 8
const MAX_HISTORY = 100

type PaletteSort = 'logical' | 'hex'

const totalOf = (inner: number, margin: number): number => inner + margin * 2

const TOOLS: Array<{ id: Tool; label: string; symbol: string }> = [
  { id: 'paint', label: 'Pincel', symbol: '✎' },
  { id: 'erase', label: 'Borrar', symbol: '⌫' },
  { id: 'fill', label: 'Relleno', symbol: '◧' },
  { id: 'picker', label: 'Cuentagotas', symbol: '⤓' },
  { id: 'select', label: 'Tijeras', symbol: '✂' }
]

function toolLabel(tool: Tool): string {
  return TOOLS.find((t) => t.id === tool)?.label ?? tool
}

function buildPaletteMapping(from: string[], to: string[]): number[] {
  const buckets = new Map<string, number[]>()
  to.forEach((hex, index) => {
    const list = buckets.get(hex)
    if (list) list.push(index)
    else buckets.set(hex, [index])
  })
  return from.map((hex) => {
    const list = buckets.get(hex)
    if (!list || list.length === 0) return -1
    return list.shift() as number
  })
}

function remapCells(cells: Int16Array, mapping: number[]): Int16Array {
  const next = new Int16Array(cells.length)
  for (let i = 0; i < cells.length; i++) {
    const value = cells[i]
    if (value >= 0 && value < mapping.length && mapping[value] >= 0) {
      next[i] = mapping[value]
    } else {
      next[i] = value
    }
  }
  return next
}

// Distinct, easy-to-spot colors used when the photo yielded fewer than 16 colors.
const EXTRA_COLORS = [
  '#ff00ff',
  '#00ffff',
  '#ffff00',
  '#ff0000',
  '#00ff00',
  '#0000ff',
  '#ff8800',
  '#8800ff',
  '#00ff88',
  '#ff0088',
  '#88ff00',
  '#0088ff',
  '#ff4444',
  '#44ff44',
  '#4444ff',
  '#ffff88',
  '#88ffff',
  '#ff88ff',
  '#884400',
  '#004488'
]

function nextPaletteColor(palette: string[]): string {
  const used = new Set(palette.map((hex) => hex.toLowerCase()))
  for (const candidate of EXTRA_COLORS) {
    if (!used.has(candidate)) return candidate
  }
  // Extremely unlikely (palette < 16), but keep the invariant if it happens.
  let i = 1
  while (i < 4096) {
    const hex = `#${((i * 2654435761) >>> 0).toString(16).padStart(8, '0').slice(0, 6)}`
    if (!used.has(hex)) return hex
    i++
  }
  return '#808080'
}

/** Maps each color of a saved template to the closest color of the current palette. */
function mapTemplatePalette(source: string[], target: string[]): number[] {
  if (target.length === 0) return source.map(() => -1)
  const targetLab = target.map((hex) => {
    const [r, g, b] = hexToRgb(hex)
    return rgbToLab(r, g, b)
  })
  return source.map((hex) => {
    const [r, g, b] = hexToRgb(hex)
    const lab = rgbToLab(r, g, b)
    let best = 0
    let bestDistance = Infinity
    for (let i = 0; i < targetLab.length; i++) {
      const distance = labDistanceSq(lab, targetLab[i])
      if (distance < bestDistance) {
        bestDistance = distance
        best = i
      }
    }
    return best
  })
}

interface DimensionFieldProps {
  id: string
  value: number
  min: number
  max: number
  disabled?: boolean
  onCommit: (value: number) => void
}

function DimensionField({
  id,
  value,
  min,
  max,
  disabled,
  onCommit
}: DimensionFieldProps): React.JSX.Element {
  const [text, setText] = useState(String(value))

  useEffect(() => {
    setText(String(value))
  }, [value])

  const commit = (): void => {
    const parsed = parseInt(text, 10)
    if (!Number.isFinite(parsed)) {
      setText(String(value))
      return
    }
    const clamped = Math.max(min, Math.min(max, parsed))
    onCommit(clamped)
    setText(String(clamped))
  }

  return (
    <input
      id={id}
      className="input"
      type="number"
      min={min}
      max={max}
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}

function HexField({
  value,
  disabled,
  onCommit
}: {
  value: string
  disabled?: boolean
  onCommit: (hex: string) => void
}): React.JSX.Element {
  const [text, setText] = useState(value)

  useEffect(() => {
    setText(value)
  }, [value])

  const commit = (): void => {
    const raw = text.trim().replace(/^#/, '')
    if (/^([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw)) {
      const full =
        raw.length === 3
          ? raw
              .split('')
              .map((c) => c + c)
              .join('')
          : raw
      onCommit(`#${full.toLowerCase()}`)
    } else {
      setText(value)
    }
  }

  return (
    <input
      className="input hex"
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}

interface PhotoState {
  image: HTMLImageElement
  url: string
  width: number
  height: number
}

interface Snapshot {
  cells: Int16Array
  innerCols: number
  innerRows: number
  margin: number
  palette: string[]
}

export default function App(): React.JSX.Element {
  const [dims, setDims] = useState({ cols: INIT_COLS, rows: INIT_ROWS })
  const [margin, setMargin] = useState(INIT_MARGIN)

  const cellsRef = useRef<Int16Array>(
    createGrid(totalOf(INIT_COLS, INIT_MARGIN), totalOf(INIT_ROWS, INIT_MARGIN))
  )

  const [version, bump] = useReducer((n: number) => n + 1, 0)
  const [, bumpHistory] = useReducer((n: number) => n + 1, 0)

  const undoStack = useRef<Snapshot[]>([])
  const redoStack = useRef<Snapshot[]>([])
  const strokeStartRef = useRef<Snapshot | null>(null)
  const preCutRef = useRef<Snapshot | null>(null)

  const [floating, setFloating] = useState<Floating | null>(null)
  const [selectShape, setSelectShape] = useState<SelectShape>('rect')
  const [pasteMode, setPasteMode] = useState<PasteMode>('over')

  const [paletteSort, setPaletteSort] = useState<PaletteSort>('hex')
  const [palette, setPalette] = useState<string[]>(() => sortPaletteByHex(DEFAULT_PALETTE))
  const [selectedColor, setSelectedColor] = useState(0)
  const [imageSwatches, setImageSwatches] = useState<string[]>([])
  const [templates, setTemplates] = useState<SavedTemplate[]>([])
  const [templateName, setTemplateName] = useState('')
  const [tool, setTool] = useState<Tool>('paint')
  const [photo, setPhoto] = useState<PhotoState | null>(null)
  const [photoPick, setPhotoPick] = useState(false)
  const [referenceOpacity, setReferenceOpacity] = useState(0)
  const [status, setStatus] = useState(
    'Paleta por defecto cargada. Abre una foto para extraer la tuya.'
  )
  const [isBusy, setIsBusy] = useState(false)

  const objectUrlRef = useRef<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadTemplates().then((list) => {
      if (!cancelled) setTemplates(list)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const snapshot = (): Snapshot => ({
    cells: cellsRef.current.slice(),
    innerCols: dims.cols,
    innerRows: dims.rows,
    margin,
    palette: palette.slice()
  })

  const pushUndo = (snap: Snapshot): void => {
    undoStack.current.push(snap)
    if (undoStack.current.length > MAX_HISTORY) undoStack.current.shift()
    redoStack.current = []
    bumpHistory()
  }

  const applySnapshot = (snap: Snapshot): void => {
    cellsRef.current = snap.cells.slice()
    setDims({ cols: snap.innerCols, rows: snap.innerRows })
    setMargin(snap.margin)
    setPalette(snap.palette)
    setSelectedColor((c) => Math.max(0, Math.min(c, snap.palette.length - 1)))
  }

  const handleUndo = (): void => {
    if (floating) return
    const prev = undoStack.current.pop()
    if (!prev) return
    redoStack.current.push(snapshot())
    applySnapshot(prev)
    bump()
    bumpHistory()
    setStatus('Deshacer')
  }

  const handleRedo = (): void => {
    if (floating) return
    const next = redoStack.current.pop()
    if (!next) return
    undoStack.current.push(snapshot())
    applySnapshot(next)
    bump()
    bumpHistory()
    setStatus('Rehacer')
  }

  const undoRef = useRef(handleUndo)
  undoRef.current = handleUndo
  const redoRef = useRef(handleRedo)
  redoRef.current = handleRedo

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redoRef.current()
        else undoRef.current()
      } else if (key === 'y') {
        e.preventDefault()
        redoRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const paintCell = (index: number, value: number): void => {
    if (floating) return
    const cells = cellsRef.current
    if (cells[index] === value) return
    cells[index] = value
    bump()
  }

  const handleStrokeStart = (): void => {
    strokeStartRef.current = snapshot()
  }

  const handleStrokeEnd = (): void => {
    const start = strokeStartRef.current
    strokeStartRef.current = null
    if (!start) return
    if (!gridsEqual(start.cells, cellsRef.current)) {
      pushUndo(start)
    }
  }

  const handleFill = (index: number): void => {
    if (floating) return
    const before = snapshot()
    const totalCols = totalOf(dims.cols, margin)
    const totalRows = totalOf(dims.rows, margin)
    if (floodFill(cellsRef.current, totalCols, totalRows, index, selectedColor)) {
      pushUndo(before)
      bump()
    }
  }

  const handlePick = (index: number): void => {
    const value = cellsRef.current[index]
    if (value >= 0 && value < palette.length) {
      setSelectedColor(value)
      setTool('paint')
    }
  }

  const updateDims = (cols: number, rows: number): void => {
    if (floating) return
    const nextCols = Math.max(MIN_DIM, Math.min(MAX_DIM, Math.round(cols)))
    const nextRows = Math.max(MIN_DIM, Math.min(MAX_DIM, Math.round(rows)))
    if (nextCols === dims.cols && nextRows === dims.rows) return

    const before = snapshot()
    cellsRef.current = rebuildSurface(
      cellsRef.current,
      dims.cols,
      dims.rows,
      margin,
      nextCols,
      nextRows,
      margin
    )
    setDims({ cols: nextCols, rows: nextRows })
    pushUndo(before)
    bump()
  }

  const updateMargin = (nextMargin: number): void => {
    if (floating) return
    const clamped = Math.max(0, Math.min(MAX_MARGIN, Math.round(nextMargin)))
    if (clamped === margin) return

    const before = snapshot()
    cellsRef.current = rebuildSurface(
      cellsRef.current,
      dims.cols,
      dims.rows,
      margin,
      dims.cols,
      dims.rows,
      clamped
    )
    setMargin(clamped)
    pushUndo(before)
    bump()
  }

  const handleShift = (dx: number, dy: number, big: boolean): void => {
    const step = big ? SECTION_CELLS : 1

    // With a floating fragment, the arrows move the fragment with precision.
    if (floating) {
      setFloating((f) => (f ? { ...f, x: f.x + dx * step, y: f.y + dy * step } : f))
      setStatus(
        `Recorte movido ${dx > 0 ? '→' : dx < 0 ? '←' : dy > 0 ? '↓' : '↑'} (${step} celda${step > 1 ? 's' : ''}).`
      )
      return
    }

    const totalCols = totalOf(dims.cols, margin)
    const totalRows = totalOf(dims.rows, margin)
    const before = snapshot()
    const next = shiftGrid(cellsRef.current, totalCols, totalRows, dx * step, dy * step)
    if (gridsEqual(before.cells, next)) return

    cellsRef.current = next
    pushUndo(before)
    bump()
    setStatus(
      `Dibujo movido ${dx > 0 ? '→' : dx < 0 ? '←' : dy > 0 ? '↓' : '↑'} (${step} celda${step > 1 ? 's' : ''}).`
    )
  }

  const commitPaletteChange = (nextPalette: string[]): void => {
    if (floating) return
    const before = snapshot()
    let finalPalette = nextPalette
    let mapping = nextPalette.map((_, index) => index)

    if (paletteSort === 'hex') {
      finalPalette = sortPaletteByHex(nextPalette)
      mapping = buildPaletteMapping(nextPalette, finalPalette)
    }

    cellsRef.current = remapCells(cellsRef.current, mapping)
    setSelectedColor((c) => {
      const next = mapping[c]
      return next !== undefined && next >= 0 ? next : c
    })
    setPalette(finalPalette)
    pushUndo(before)
    bump()
  }

  const applyColor = (hex: string, note?: string): void => {
    if (floating || palette.length === 0) return
    const next = palette.slice()
    next[selectedColor] = hex
    commitPaletteChange(next)
    setStatus(note ?? `Color ${selectedColor} cambiado a ${hex}.`)
  }

  const handlePhotoPick = (r: number, g: number, b: number): void => {
    const hex = rgbToHex(r, g, b)
    applyColor(hex, `Color ${selectedColor} reemplazado por ${hex} (desde la foto).`)
  }

  const handleSortPalette = (mode: PaletteSort): void => {
    if (floating || mode === paletteSort) return
    const ordered = mode === 'hex' ? sortPaletteByHex(palette) : sortPalette(palette)
    const before = snapshot()
    const mapping = buildPaletteMapping(palette, ordered)

    cellsRef.current = remapCells(cellsRef.current, mapping)
    setSelectedColor((c) => {
      const next = mapping[c]
      return next !== undefined && next >= 0 ? next : c
    })
    setPalette(ordered)
    setPaletteSort(mode)
    pushUndo(before)
    bump()
    setStatus(
      mode === 'hex'
        ? 'Paleta ordenada por hex: blanco → negro.'
        : 'Paleta ordenada lógicamente (grises y matices).'
    )
  }

  const handleAddColor = (): void => {
    if (floating || palette.length >= PALETTE_SIZE) return
    const color = nextPaletteColor(palette)
    const before = snapshot()
    const next = [...palette, color]

    let finalPalette = next
    let mapping = next.map((_, index) => index)
    if (paletteSort === 'hex') {
      finalPalette = sortPaletteByHex(next)
      mapping = buildPaletteMapping(next, finalPalette)
    }

    cellsRef.current = remapCells(cellsRef.current, mapping)
    const newIndex = mapping[next.length - 1]
    setPalette(finalPalette)
    setSelectedColor(newIndex >= 0 ? newIndex : finalPalette.length - 1)
    pushUndo(before)
    bump()
    setStatus(
      `Color ${color} añadido (${finalPalette.length}/${PALETTE_SIZE}). Edítalo en el selector de color.`
    )
  }

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setIsBusy(true)
    setStatus('Leyendo foto y extrayendo paleta...')
    try {
      const { image, url } = await loadImageFromFile(file)
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = url

      const data = imageDataFromImage(image, 256)
      const extracted = extractPalette(data, PALETTE_SIZE)
      const rich = extractPalette(data, 48)

      setPhoto({ image, url, width: image.naturalWidth, height: image.naturalHeight })
      setPhotoPick(false)
      setFloating(null)
      preCutRef.current = null
      setImageSwatches(rich)

      undoStack.current = []
      redoStack.current = []
      bumpHistory()

      if (extracted.length > 0) {
        const ordered = paletteSort === 'hex' ? sortPaletteByHex(extracted) : extracted
        setPalette(ordered)
        setSelectedColor(0)
        setStatus(
          `Paleta de ${ordered.length} colores extraída. Dibuja o genera un boceto automático.`
        )
      } else {
        setStatus('No se pudieron extraer colores de esta foto.')
      }
    } catch {
      setStatus('Error al cargar la imagen. Prueba con otra foto.')
    } finally {
      setIsBusy(false)
    }
  }

  const handleAutoFill = (): void => {
    if (floating) return
    if (!photo) {
      setStatus('Abre una foto primero para generar un boceto.')
      return
    }
    if (palette.length === 0) return

    setIsBusy(true)
    try {
      const before = snapshot()
      const inner = autoFillFromImage(photo.image, dims.cols, dims.rows, palette)
      const totalCols = totalOf(dims.cols, margin)
      const totalRows = totalOf(dims.rows, margin)
      const surface = createGrid(totalCols, totalRows)
      for (let y = 0; y < dims.rows; y++) {
        for (let x = 0; x < dims.cols; x++) {
          surface[(y + margin) * totalCols + (x + margin)] = inner[y * dims.cols + x]
        }
      }
      cellsRef.current = surface
      pushUndo(before)
      bump()
      setStatus('Boceto automático generado. Edítalo con las herramientas.')
    } finally {
      setIsBusy(false)
    }
  }

  const handleClear = (): void => {
    if (floating) return
    const before = snapshot()
    const totalCols = totalOf(dims.cols, margin)
    const totalRows = totalOf(dims.rows, margin)
    const next = createGrid(totalCols, totalRows)
    if (gridsEqual(before.cells, next)) {
      setStatus('El dibujo ya está vacío.')
      return
    }
    cellsRef.current = next
    pushUndo(before)
    bump()
    setStatus('Dibujo vaciado.')
  }

  const handleSaveTemplate = async (): Promise<void> => {
    if (floating) return
    const totalCols = totalOf(dims.cols, margin)
    const cells: number[] = []
    let painted = false
    for (let y = 0; y < dims.rows; y++) {
      for (let x = 0; x < dims.cols; x++) {
        const value = cellsRef.current[(y + margin) * totalCols + (x + margin)]
        cells.push(value)
        if (value >= 0) painted = true
      }
    }
    if (!painted) {
      setStatus('No hay dibujo que guardar como planilla.')
      return
    }

    const name = templateName.trim() || `Planilla ${templates.length + 1}`
    const template: SavedTemplate = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      cols: dims.cols,
      rows: dims.rows,
      palette: palette.slice(),
      cells,
      createdAt: Date.now()
    }
    const next = [template, ...templates]
    setTemplates(next)
    setTemplateName('')
    const saved = await persistTemplates(next)
    setStatus(
      saved
        ? `Planilla "${name}" guardada (${dims.cols}×${dims.rows}).`
        : 'La planilla quedó en esta sesión, pero no se pudo escribir en disco.'
    )
  }

  const handleLoadTemplate = (template: SavedTemplate): void => {
    if (floating) return
    const cols = Math.max(MIN_DIM, Math.min(MAX_DIM, template.cols))
    const rows = Math.max(MIN_DIM, Math.min(MAX_DIM, template.rows))
    const totalCols = totalOf(cols, margin)
    const totalRows = totalOf(rows, margin)
    const sameSize = cols === dims.cols && rows === dims.rows
    const before = snapshot()
    const surface = sameSize ? cellsRef.current.slice() : createGrid(totalCols, totalRows)

    // Replace the inner drawing; if the size changed the margin was reset too.
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        surface[(y + margin) * totalCols + (x + margin)] = EMPTY
      }
    }

    const mapping = mapTemplatePalette(template.palette, palette)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const value = template.cells[y * template.cols + x]
        if (typeof value !== 'number' || value < 0) continue
        const mapped =
          value < mapping.length ? mapping[value] : Math.min(value, palette.length - 1)
        if (mapped < 0) continue
        surface[(y + margin) * totalCols + (x + margin)] = mapped
      }
    }

    cellsRef.current = surface
    setDims({ cols, rows })
    pushUndo(before)
    bump()
    setStatus(
      `Planilla "${template.name}" cargada${sameSize ? '' : ` (${cols}×${rows}; el margen se reinició)`}.`
    )
  }

  const handleDeleteTemplate = async (id: string): Promise<void> => {
    const template = templates.find((t) => t.id === id)
    if (!template) return
    if (!window.confirm(`¿Borrar la planilla "${template.name}"?`)) return
    const next = templates.filter((t) => t.id !== id)
    setTemplates(next)
    const saved = await persistTemplates(next)
    setStatus(
      saved
        ? `Planilla "${template.name}" eliminada.`
        : 'Planilla eliminada de esta sesión, pero no se pudo escribir en disco.'
    )
  }

  const handleLiftSelection = (mask: Uint8Array): void => {
    if (floating) return
    const totalCols = totalOf(dims.cols, margin)
    const totalRows = totalOf(dims.rows, margin)
    const before = snapshot()
    const fragment = liftSelection(cellsRef.current, totalCols, totalRows, mask)

    if (!fragment) {
      setStatus('La selección no contiene píxeles.')
      return
    }

    preCutRef.current = before
    setFloating(fragment)
    bump()
    setStatus(
      'Fragmento separado: arrástralo y haz clic fuera (o Enter) para colocarlo. Esc cancela.'
    )
  }

  const handleMoveFloating = (x: number, y: number): void => {
    setFloating((f) => (f ? { ...f, x, y } : f))
  }

  const handleCommitFloating = (): void => {
    const f = floating
    if (!f) return
    const totalCols = totalOf(dims.cols, margin)
    const totalRows = totalOf(dims.rows, margin)
    stampFloating(cellsRef.current, totalCols, totalRows, f, pasteMode)
    const before = preCutRef.current
    preCutRef.current = null
    setFloating(null)
    if (before) pushUndo(before)
    bump()
    setStatus(
      pasteMode === 'over'
        ? 'Fragmento colocado encima del dibujo.'
        : 'Fragmento colocado debajo del dibujo (solo rellenó huecos).'
    )
  }

  const handleCancelFloating = (): void => {
    if (!floating) return
    const before = preCutRef.current
    if (before) cellsRef.current = before.cells.slice()
    preCutRef.current = null
    setFloating(null)
    bump()
    setStatus('Movimiento cancelado.')
  }

  const commitRef = useRef(handleCommitFloating)
  commitRef.current = handleCommitFloating
  const cancelRef = useRef(handleCancelFloating)
  cancelRef.current = handleCancelFloating

  useEffect(() => {
    if (!floating) return
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        commitRef.current()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        cancelRef.current()
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? SECTION_CELLS : 1
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
        setFloating((f) => (f ? { ...f, x: f.x + dx * step, y: f.y + dy * step } : f))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [floating])

  const handleExport = async (): Promise<void> => {
    const totalCols = totalOf(dims.cols, margin)
    const scale = Math.max(8, Math.floor(1024 / Math.max(dims.cols, dims.rows)))
    const canvas = document.createElement('canvas')
    canvas.width = dims.cols * scale
    canvas.height = dims.rows * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const cells = cellsRef.current
    for (let y = 0; y < dims.rows; y++) {
      for (let x = 0; x < dims.cols; x++) {
        const value = cells[(y + margin) * totalCols + (x + margin)]
        if (value >= 0 && value < palette.length) {
          ctx.fillStyle = palette[value]
          ctx.fillRect(x * scale, y * scale, scale, scale)
        }
      }
    }

    const dataUrl = canvas.toDataURL('image/png')
    const defaultName = `pixel-art-${dims.cols}x${dims.rows}.png`

    if (window.electronAPI?.savePng) {
      const result = await window.electronAPI.savePng(dataUrl, defaultName)
      setStatus(
        result.saved
          ? `PNG guardado en ${result.filePath} (el margen no se exporta).`
          : 'Exportación cancelada.'
      )
    } else {
      const link = document.createElement('a')
      link.href = dataUrl
      link.download = defaultName
      link.click()
      setStatus('PNG exportado (el margen no se exporta).')
    }
  }

  const openFileDialog = (): void => fileInputRef.current?.click()

  const canUndo = undoStack.current.length > 0
  const canRedo = redoStack.current.length > 0

  const currentHex = palette[selectedColor] ?? '#000000'
  const [curR, curG, curB] = hexToRgb(currentHex)
  const currentLab = rgbToLab(curR, curG, curB)
  const similarColors: string[] = []
  {
    const seen = new Set<string>()
    const ranked = imageSwatches
      .map((hex) => {
        const [r, g, b] = hexToRgb(hex)
        return { hex, d: labDistanceSq(rgbToLab(r, g, b), currentLab) }
      })
      .filter((entry) => entry.d < 900 && entry.hex.toLowerCase() !== currentHex.toLowerCase())
      .sort((a, b) => a.d - b.d)
    for (const entry of ranked) {
      if (!seen.has(entry.hex)) {
        seen.add(entry.hex)
        similarColors.push(entry.hex)
      }
      if (similarColors.length >= 6) break
    }
  }
  const midpointHex = ((): string => {
    const list = similarColors.length > 0 ? similarColors : [currentHex]
    let r = 0
    let g = 0
    let b = 0
    for (const hex of list) {
      const [rr, gg, bb] = hexToRgb(hex)
      r += rr
      g += gg
      b += bb
    }
    return rgbToHex(Math.round(r / list.length), Math.round(g / list.length), Math.round(b / list.length))
  })()

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" />
          Pixel Art Studio
        </div>
        <div className="topbar-actions">
          <button
            className="btn icon"
            onClick={handleUndo}
            disabled={!canUndo || !!floating}
            title="Deshacer (Ctrl+Z)"
          >
            ↶
          </button>
          <button
            className="btn icon"
            onClick={handleRedo}
            disabled={!canRedo || !!floating}
            title="Rehacer (Ctrl+Y)"
          >
            ↷
          </button>
          <span className="topbar-sep" />
          <button className="btn" onClick={openFileDialog} disabled={isBusy}>
            Abrir foto
          </button>
          <button className="btn primary" onClick={handleExport}>
            Exportar PNG
          </button>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFile}
        style={{ display: 'none' }}
      />

      <div className="workspace">
        <aside className="sidebar">
          <section className="section">
            <h2>Foto original</h2>
            <PhotoPanel image={photo?.image ?? null} pickMode={photoPick} onPick={handlePhotoPick} />
            {photo && (
              <div className="photo-meta">
                {photo.width} × {photo.height} px
              </div>
            )}
            <button className="btn wide" onClick={openFileDialog} disabled={isBusy}>
              Abrir / cambiar foto
            </button>
            <button
              className={`btn wide${photoPick ? ' active' : ''}`}
              onClick={() => setPhotoPick((v) => !v)}
              disabled={!photo || palette.length === 0 || !!floating}
              title="Toma un color de la foto y reemplaza el color de paleta seleccionado"
            >
              {photoPick ? 'Eligiendo color… clic en la foto' : 'Reemplazar color desde la foto'}
            </button>
            <p className="hint">
              Elige un color de la paleta y pulsa el botón para sustituirlo por uno de la foto.
            </p>
          </section>

          <section className="section">
            <h2>
              Paleta ({palette.length}/{PALETTE_SIZE})
            </h2>
            <div className="palette">
              {palette.map((hex, index) => (
                <button
                  key={`${hex}-${index}`}
                  className={`swatch${index === selectedColor ? ' active' : ''}`}
                  style={{ backgroundColor: hex }}
                  title={hex}
                  onClick={() => {
                    setSelectedColor(index)
                    setTool('paint')
                  }}
                >
                  <span className="swatch-idx">{index}</span>
                </button>
              ))}
            </div>

            {palette.length < PALETTE_SIZE && (
              <>
                <button className="btn wide" onClick={handleAddColor} disabled={!!floating}>
                  Añadir color ({PALETTE_SIZE - palette.length} restante
                  {PALETTE_SIZE - palette.length === 1 ? '' : 's'})
                </button>
                <p className="hint">
                  Esta foto no usó todos los colores. Añade los que necesites y edítalos en el
                  selector de abajo.
                </p>
              </>
            )}

            <div className="color-editor">
              <div className="color-editor-head">
                <input
                  type="color"
                  className="color-input"
                  value={currentHex}
                  onChange={(e) => applyColor(e.target.value)}
                  disabled={!!floating}
                  title="Elegir color"
                />
                <HexField value={currentHex} disabled={!!floating} onCommit={(hex) => applyColor(hex)} />
              </div>
              {similarColors.length > 0 ? (
                <div className="similar-block">
                  <span className="mini-label">Similares de la foto</span>
                  <div className="similar-row">
                    {similarColors.map((hex) => (
                      <button
                        key={hex}
                        className="mini-swatch"
                        style={{ backgroundColor: hex }}
                        title={hex}
                        onClick={() => applyColor(hex)}
                        disabled={!!floating}
                      />
                    ))}
                  </div>
                  <span className="mini-label">Punto medio</span>
                  <button
                    className="mini-swatch midpoint"
                    style={{ backgroundColor: midpointHex }}
                    title={`Punto medio: ${midpointHex}`}
                    onClick={() => applyColor(midpointHex)}
                    disabled={!!floating}
                  />
                </div>
              ) : (
                <p className="hint">Abre una foto para ver tonos similares y su punto medio.</p>
              )}
            </div>

            <div className="chips">
              <button
                className={`chip${paletteSort === 'logical' ? ' active' : ''}`}
                onClick={() => handleSortPalette('logical')}
                disabled={!!floating}
                title="Grises y matices"
              >
                Lógico
              </button>
              <button
                className={`chip${paletteSort === 'hex' ? ' active' : ''}`}
                onClick={() => handleSortPalette('hex')}
                disabled={!!floating}
                title="FFFFFF primero, 000000 último"
              >
                Hex: blanco→negro
              </button>
            </div>
          </section>

          <section className="section">
            <h2>Herramientas</h2>
            <div className="tool-grid">
              {TOOLS.map((item) => (
                <button
                  key={item.id}
                  className={`tool${tool === item.id ? ' active' : ''}`}
                  onClick={() => setTool(item.id)}
                  disabled={!!floating}
                >
                  <span className="tool-symbol">{item.symbol}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
            <p className="hint">Clic derecho borra. Espacio + arrastrar mueve la vista.</p>
          </section>

          <section className="section">
            <h2>Selección (Tijeras)</h2>
            <div className="chips">
              <button
                className={`chip${selectShape === 'rect' ? ' active' : ''}`}
                onClick={() => setSelectShape('rect')}
              >
                Cuadrado
              </button>
              <button
                className={`chip${selectShape === 'lasso' ? ' active' : ''}`}
                onClick={() => setSelectShape('lasso')}
              >
                Abstracta
              </button>
            </div>

            <div className="priority-block">
              <span className="mini-label">Al colocar el recorte</span>
              <div className="chips">
                <button
                  className={`chip${pasteMode === 'over' ? ' active' : ''}`}
                  onClick={() => setPasteMode('over')}
                  title="El fragmento tapa los píxeles que haya debajo"
                >
                  Recorte encima
                </button>
                <button
                  className={`chip${pasteMode === 'under' ? ' active' : ''}`}
                  onClick={() => setPasteMode('under')}
                  title="El dibujo existente tapa el fragmento; solo rellena huecos"
                >
                  Dibujo encima
                </button>
              </div>
            </div>

            {floating ? (
              <div className="row-2">
                <button className="btn" onClick={handleCommitFloating}>
                  Colocar (Enter)
                </button>
                <button className="btn danger" onClick={handleCancelFloating}>
                  Cancelar (Esc)
                </button>
              </div>
            ) : (
              <p className="hint">
                Con Tijeras: arrastra para seleccionar. Luego arrastra el fragmento y haz clic
                fuera de él para colocarlo.
              </p>
            )}
          </section>

          <section className="section">
            <h2>Cuadrícula</h2>
            <div className="chips">
              {[16, 32, 48, 64].map((n) => (
                <button
                  key={n}
                  className={`chip${dims.cols === n && dims.rows === n ? ' active' : ''}`}
                  onClick={() => updateDims(n, n)}
                  disabled={!!floating}
                >
                  {n}×{n}
                </button>
              ))}
            </div>
            <div className="field">
              <label htmlFor="cols">Ancho</label>
              <DimensionField
                id="cols"
                value={dims.cols}
                min={MIN_DIM}
                max={MAX_DIM}
                disabled={!!floating}
                onCommit={(n) => updateDims(n, dims.rows)}
              />
            </div>
            <div className="field">
              <label htmlFor="rows">Alto</label>
              <DimensionField
                id="rows"
                value={dims.rows}
                min={MIN_DIM}
                max={MAX_DIM}
                disabled={!!floating}
                onCommit={(n) => updateDims(dims.cols, n)}
              />
            </div>
            <button className="btn wide" onClick={handleAutoFill} disabled={!photo || isBusy || !!floating}>
              Auto-boceto desde foto
            </button>
            <button className="btn wide danger" onClick={handleClear} disabled={!!floating}>
              Vaciar dibujo
            </button>
          </section>

          <section className="section">
            <h2>Planillas</h2>
            <input
              className="input template-name"
              type="text"
              placeholder="Nombre de la planilla"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              disabled={!!floating}
            />
            <button
              className="btn wide"
              onClick={() => void handleSaveTemplate()}
              disabled={!!floating}
            >
              Guardar dibujo como planilla
            </button>

            {templates.length === 0 ? (
              <p className="hint">
                Guarda el dibujo actual y reutilízalo como base para otras fotos.
              </p>
            ) : (
              <div className="template-list">
                {templates.map((template) => (
                  <div className="template-item" key={template.id}>
                    <div className="template-info">
                      <span className="template-name-label">{template.name}</span>
                      <span className="template-meta">
                        {template.cols}×{template.rows}
                      </span>
                    </div>
                    <div className="template-actions">
                      <button
                        className="chip"
                        onClick={() => handleLoadTemplate(template)}
                        disabled={!!floating}
                      >
                        Cargar
                      </button>
                      <button
                        className="chip danger"
                        onClick={() => void handleDeleteTemplate(template.id)}
                        disabled={!!floating}
                        title="Borrar planilla"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <p className="hint">
              Se guardan en tu equipo. Al cargar una planilla, sus colores se adaptan a la paleta
              actual.
            </p>
          </section>

          <section className="section">
            <h2>Margen</h2>
            <div className="chips">
              {[0, 2, 4, 8].map((m) => (
                <button
                  key={m}
                  className={`chip${margin === m ? ' active' : ''}`}
                  onClick={() => updateMargin(m)}
                  disabled={!!floating}
                >
                  {m} celda{m === 1 ? '' : 's'}
                </button>
              ))}
            </div>
            <p className="hint warning">
              El margen sirve para detalles fuera de la cuadrícula. Se guarda, pero NO se exporta:
              se borra al exportar el dibujo.
            </p>
          </section>

          <section className="section">
            <h2>{floating ? 'Mover recorte' : 'Mover dibujo'}</h2>
            <div className="nudge-grid">
              <span />
              <button
                className="btn nudge"
                onClick={(e) => handleShift(0, -1, e.shiftKey)}
                title="Subir (Shift = 8 celdas)"
              >
                ↑
              </button>
              <span />
              <button
                className="btn nudge"
                onClick={(e) => handleShift(-1, 0, e.shiftKey)}
                title="Izquierda (Shift = 8 celdas)"
              >
                ←
              </button>
              <button
                className="btn nudge"
                onClick={(e) => handleShift(0, 1, e.shiftKey)}
                title="Bajar (Shift = 8 celdas)"
              >
                ↓
              </button>
              <button
                className="btn nudge"
                onClick={(e) => handleShift(1, 0, e.shiftKey)}
                title="Derecha (Shift = 8 celdas)"
              >
                →
              </button>
            </div>
            <p className="hint">
              {floating
                ? 'Mueve el recorte con precisión: 1 celda por clic o flecha (Shift = 8).'
                : 'Desplaza todo el dibujo. Shift = 8 celdas (una sección).'}
            </p>
          </section>

          <section className="section">
            <h2>Referencia</h2>
            <div className="field">
              <label htmlFor="opacity">Opacidad</label>
              <input
                id="opacity"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={referenceOpacity}
                onChange={(e) => setReferenceOpacity(parseFloat(e.target.value))}
                disabled={!photo}
              />
            </div>
            <p className="hint">Muestra la foto bajo la cuadrícula para calcar.</p>
          </section>
        </aside>

        <main className="canvas-area">
          <PixelCanvas
            cellsRef={cellsRef}
            version={version}
            innerCols={dims.cols}
            innerRows={dims.rows}
            margin={margin}
            palette={palette}
            tool={tool}
            selectShape={selectShape}
            selectedColor={selectedColor}
            referenceImage={photo?.image ?? null}
            referenceOpacity={referenceOpacity}
            floating={floating}
            onPaint={paintCell}
            onFill={handleFill}
            onPick={handlePick}
            onStrokeStart={handleStrokeStart}
            onStrokeEnd={handleStrokeEnd}
            onLiftSelection={handleLiftSelection}
            onMoveFloating={handleMoveFloating}
            onDropFloating={handleCommitFloating}
          />
          <div className="statusbar">
            <span className={`busy-dot${isBusy ? ' on' : ''}`} />
            <span className="status-text">{status}</span>
            <span className="status-right">
              {dims.cols}×{dims.rows} · {toolLabel(tool)} · color {selectedColor}
            </span>
          </div>
        </main>
      </div>
    </div>
  )
}

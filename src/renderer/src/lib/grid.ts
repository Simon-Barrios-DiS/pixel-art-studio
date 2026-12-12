// The pixel grid model.
// Each cell is an integer: -1 means empty (transparent), otherwise it is an
// index into the active palette. Stored in a flat Int16Array of length cols*rows.
import { rgbToLab } from './color'
import { sampleImageToGrid } from './image'
import { buildLabCache, nearestIndex } from './quantize'

export const EMPTY = -1

export interface Floating {
  data: Int16Array
  cols: number
  rows: number
  x: number
  y: number
}

export type SelectShape = 'rect' | 'lasso'

/**
 * What wins when a floating fragment is placed over existing pixels:
 * - 'over': the fragment overwrites the drawing.
 * - 'under': the drawing stays on top; the fragment only fills empty cells.
 */
export type PasteMode = 'over' | 'under'

export function createGrid(cols: number, rows: number): Int16Array {
  const cells = new Int16Array(cols * rows)
  cells.fill(EMPTY)
  return cells
}

/** Resizes the grid, preserving overlapping content from the top-left origin. */
export function resizeGrid(
  oldCells: Int16Array,
  oldCols: number,
  oldRows: number,
  newCols: number,
  newRows: number
): Int16Array {
  const next = createGrid(newCols, newRows)
  const copyCols = Math.min(oldCols, newCols)
  const copyRows = Math.min(oldRows, newRows)
  for (let y = 0; y < copyRows; y++) {
    for (let x = 0; x < copyCols; x++) {
      next[y * newCols + x] = oldCells[y * oldCols + x]
    }
  }
  return next
}

/**
 * Rebuilds a surface when the inner size and/or margin changes. Only the inner
 * (exportable) region is preserved; the decorative margin is reset.
 */
export function rebuildSurface(
  oldCells: Int16Array,
  oldInnerCols: number,
  oldInnerRows: number,
  oldMargin: number,
  newInnerCols: number,
  newInnerRows: number,
  newMargin: number
): Int16Array {
  const oldTotalCols = oldInnerCols + oldMargin * 2
  const newTotalCols = newInnerCols + newMargin * 2
  const newTotalRows = newInnerRows + newMargin * 2
  const next = createGrid(newTotalCols, newTotalRows)

  const copyCols = Math.min(oldInnerCols, newInnerCols)
  const copyRows = Math.min(oldInnerRows, newInnerRows)
  for (let y = 0; y < copyRows; y++) {
    for (let x = 0; x < copyCols; x++) {
      const oldIndex = (y + oldMargin) * oldTotalCols + (x + oldMargin)
      const newIndex = (y + newMargin) * newTotalCols + (x + newMargin)
      next[newIndex] = oldCells[oldIndex]
    }
  }
  return next
}

/** Shifts all artwork by (dx, dy) cells, filling the vacated area with EMPTY. */
export function shiftGrid(
  cells: Int16Array,
  cols: number,
  rows: number,
  dx: number,
  dy: number
): Int16Array {
  const next = createGrid(cols, rows)
  for (let y = 0; y < rows; y++) {
    const sy = y - dy
    if (sy < 0 || sy >= rows) continue
    for (let x = 0; x < cols; x++) {
      const sx = x - dx
      if (sx < 0 || sx >= cols) continue
      next[y * cols + x] = cells[sy * cols + sx]
    }
  }
  return next
}

export function gridsEqual(a: Int16Array, b: Int16Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

/** 4-connected flood fill. Mutates `cells` in place. */
export function floodFill(
  cells: Int16Array,
  cols: number,
  rows: number,
  startIndex: number,
  value: number
): boolean {
  const total = cols * rows
  if (startIndex < 0 || startIndex >= total) return false
  const target = cells[startIndex]
  if (target === value) return false

  const stack: number[] = [startIndex]
  let changed = false

  while (stack.length > 0) {
    const index = stack.pop() as number
    if (cells[index] !== target) continue
    cells[index] = value
    changed = true

    const x = index % cols
    const y = (index / cols) | 0

    if (x > 0) stack.push(index - 1)
    if (x < cols - 1) stack.push(index + 1)
    if (y > 0) stack.push(index - cols)
    if (y < rows - 1) stack.push(index + cols)
  }

  return changed
}

/**
 * Builds an initial draft by mapping each grid cell to the perceptually closest
 * palette color of the average photo color for that region.
 */
export function autoFillFromImage(
  img: HTMLImageElement,
  cols: number,
  rows: number,
  palette: string[]
): Int16Array {
  const cells = createGrid(cols, rows)
  if (palette.length === 0) return cells

  const data = sampleImageToGrid(img, cols, rows)
  const cache = buildLabCache(palette)
  const px = data.data

  for (let i = 0; i < cols * rows; i++) {
    const o = i * 4
    if (px[o + 3] < 16) {
      cells[i] = EMPTY
      continue
    }
    const lab = rgbToLab(px[o], px[o + 1], px[o + 2])
    cells[i] = nearestIndex(lab, cache)
  }

  return cells
}

// ---------- Selection (scissors) ----------

export function createMask(totalCols: number, totalRows: number): Uint8Array {
  return new Uint8Array(totalCols * totalRows)
}

export function rectMask(
  totalCols: number,
  totalRows: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): Uint8Array {
  const mask = createMask(totalCols, totalRows)
  const minX = Math.max(0, Math.min(x0, x1))
  const maxX = Math.min(totalCols - 1, Math.max(x0, x1))
  const minY = Math.max(0, Math.min(y0, y1))
  const maxY = Math.min(totalRows - 1, Math.max(y0, y1))
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      mask[y * totalCols + x] = 1
    }
  }
  return mask
}

function pointInPolygon(
  px: number,
  py: number,
  points: Array<{ x: number; y: number }>
): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x
    const yi = points[i].y
    const xj = points[j].x
    const yj = points[j].y
    const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

export function polygonMask(
  totalCols: number,
  totalRows: number,
  points: Array<{ x: number; y: number }>
): Uint8Array {
  const mask = createMask(totalCols, totalRows)
  if (points.length < 3) return mask
  for (let y = 0; y < totalRows; y++) {
    for (let x = 0; x < totalCols; x++) {
      if (pointInPolygon(x + 0.5, y + 0.5, points)) {
        mask[y * totalCols + x] = 1
      }
    }
  }
  return mask
}

/**
 * Lifts the pixels covered by `mask` out of `layer` (clearing them) and returns
 * them as a floating fragment, or null if the selection holds no pixels.
 */
export function liftSelection(
  layer: Int16Array,
  totalCols: number,
  totalRows: number,
  mask: Uint8Array
): Floating | null {
  let minX = totalCols
  let minY = totalRows
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < totalRows; y++) {
    for (let x = 0; x < totalCols; x++) {
      const i = y * totalCols + x
      if (mask[i] && layer[i] >= 0) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }

  if (maxX < 0) return null

  const w = maxX - minX + 1
  const h = maxY - minY + 1
  const data = new Int16Array(w * h)
  data.fill(EMPTY)

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const i = y * totalCols + x
      if (mask[i] && layer[i] >= 0) {
        data[(y - minY) * w + (x - minX)] = layer[i]
      }
    }
  }

  for (let y = 0; y < totalRows; y++) {
    for (let x = 0; x < totalCols; x++) {
      const i = y * totalCols + x
      if (mask[i]) layer[i] = EMPTY
    }
  }

  return { data, cols: w, rows: h, x: minX, y: minY }
}

/** Stamps a floating fragment into `layer`, respecting the paste priority. */
export function stampFloating(
  layer: Int16Array,
  totalCols: number,
  totalRows: number,
  floating: Floating,
  mode: PasteMode = 'over'
): void {
  for (let ly = 0; ly < floating.rows; ly++) {
    for (let lx = 0; lx < floating.cols; lx++) {
      const value = floating.data[ly * floating.cols + lx]
      if (value < 0) continue
      const gx = floating.x + lx
      const gy = floating.y + ly
      if (gx < 0 || gy < 0 || gx >= totalCols || gy >= totalRows) continue
      const target = gy * totalCols + gx
      if (mode === 'under' && layer[target] !== EMPTY) continue
      layer[target] = value
    }
  }
}

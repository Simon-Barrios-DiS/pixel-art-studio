import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EMPTY, polygonMask, rectMask, type Floating, type SelectShape } from '../lib/grid'

export type Tool = 'paint' | 'erase' | 'fill' | 'picker' | 'select'

interface PixelCanvasProps {
  cellsRef: React.MutableRefObject<Int16Array>
  version: number
  innerCols: number
  innerRows: number
  margin: number
  palette: string[]
  tool: Tool
  selectShape: SelectShape
  selectedColor: number
  referenceImage: HTMLImageElement | null
  referenceOpacity: number
  floating: Floating | null
  onPaint: (index: number, value: number) => void
  onFill: (index: number) => void
  onPick: (index: number) => void
  onStrokeStart: () => void
  onStrokeEnd: () => void
  onLiftSelection: (mask: Uint8Array) => void
  onMoveFloating: (x: number, y: number) => void
  onDropFloating: () => void
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 24

interface SelState {
  active: boolean
  mode: SelectShape
  startX: number
  startY: number
  curX: number
  curY: number
  points: Array<{ x: number; y: number }>
}

export default function PixelCanvas({
  cellsRef,
  version,
  innerCols,
  innerRows,
  margin,
  palette,
  tool,
  selectShape,
  selectedColor,
  referenceImage,
  referenceOpacity,
  floating,
  onPaint,
  onFill,
  onPick,
  onStrokeStart,
  onStrokeEnd,
  onLiftSelection,
  onMoveFloating,
  onDropFloating
}: PixelCanvasProps): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const checkerRef = useRef<HTMLCanvasElement | null>(null)
  const strokeRef = useRef<{ active: boolean; erase: boolean }>({ active: false, erase: false })
  const panRef = useRef({ active: false, startX: 0, startY: 0, left: 0, top: 0 })
  const dragFloatRef = useRef({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 })
  const selRef = useRef<SelState>({
    active: false,
    mode: 'rect',
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
    points: []
  })

  const [size, setSize] = useState({ w: 0, h: 0 })
  const [zoom, setZoom] = useState(1)
  const [spacePan, setSpacePan] = useState(false)
  const [selRect, setSelRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null
  )
  const [selPath, setSelPath] = useState<Array<{ x: number; y: number }> | null>(null)

  const totalCols = innerCols + margin * 2
  const totalRows = innerRows + margin * 2

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect
      setSize({ w: rect.width, h: rect.height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fitCell = useMemo(() => {
    if (size.w <= 0 || size.h <= 0) return 0
    return Math.max(1, Math.floor(Math.min(size.w / totalCols, size.h / totalRows)))
  }, [size.w, size.h, totalCols, totalRows])

  const cellSize = fitCell > 0 ? Math.max(1, Math.round(fitCell * zoom)) : 0
  const cssWidth = cellSize * totalCols
  const cssHeight = cellSize * totalRows

  const panning = spacePan

  // Space temporarily enables panning.
  useEffect(() => {
    const isInteractive = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false
      return (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'BUTTON' ||
        target.isContentEditable
      )
    }
    const onDown = (e: KeyboardEvent): void => {
      if (e.code === 'Space' && !isInteractive(e.target)) {
        e.preventDefault()
        setSpacePan(true)
      }
    }
    const onUp = (e: KeyboardEvent): void => {
      if (e.code === 'Space') setSpacePan(false)
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
    }
  }, [])

  const zoomTo = useCallback(
    (next: number, clientX?: number, clientY?: number): void => {
      const stage = stageRef.current
      if (!stage || fitCell <= 0) return
      const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
      if (Math.abs(clamped - zoom) < 0.001) return

      const newCell = Math.max(1, Math.round(fitCell * clamped))
      const rect = stage.getBoundingClientRect()
      const fx = clientX !== undefined ? clientX - rect.left : stage.clientWidth / 2
      const fy = clientY !== undefined ? clientY - rect.top : stage.clientHeight / 2
      const contentX = stage.scrollLeft + fx
      const contentY = stage.scrollTop + fy
      const scale = newCell / cellSize

      setZoom(clamped)
      requestAnimationFrame(() => {
        stage.scrollLeft = contentX * scale - fx
        stage.scrollTop = contentY * scale - fy
      })
    },
    [cellSize, fitCell, zoom]
  )

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
      zoomTo(zoom * factor, e.clientX, e.clientY)
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [zoom, zoomTo])

  const drawCells = (ctx: CanvasRenderingContext2D, cells: Int16Array): void => {
    for (let y = 0; y < totalRows; y++) {
      for (let x = 0; x < totalCols; x++) {
        const value = cells[y * totalCols + x]
        if (value >= 0 && value < palette.length) {
          ctx.fillStyle = palette[value]
          ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize)
        }
      }
    }
  }

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || cellSize <= 0) return

    const dpr = window.devicePixelRatio || 1
    const targetW = Math.max(1, Math.round(cssWidth * dpr))
    const targetH = Math.max(1, Math.round(cssHeight * dpr))
    if (canvas.width !== targetW) canvas.width = targetW
    if (canvas.height !== targetH) canvas.height = targetH

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = false

    // Transparency checkerboard.
    let checker = checkerRef.current
    if (!checker) {
      const tile = document.createElement('canvas')
      tile.width = 16
      tile.height = 16
      const tctx = tile.getContext('2d')
      if (tctx) {
        tctx.fillStyle = '#141a2b'
        tctx.fillRect(0, 0, 16, 16)
        tctx.fillStyle = '#0f1424'
        tctx.fillRect(0, 0, 8, 8)
        tctx.fillRect(8, 8, 8, 8)
      }
      checker = tile
      checkerRef.current = tile
    }
    const pattern = ctx.createPattern(checker, 'repeat')
    if (pattern) {
      ctx.fillStyle = pattern
      ctx.fillRect(0, 0, cssWidth, cssHeight)
    }

    const ix = margin * cellSize
    const iy = margin * cellSize
    const iw = innerCols * cellSize
    const ih = innerRows * cellSize

    // Reference photo, aligned to the exportable inner region only.
    if (referenceImage && referenceOpacity > 0) {
      ctx.save()
      ctx.globalAlpha = Math.min(1, Math.max(0, referenceOpacity))
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(referenceImage, ix, iy, iw, ih)
      ctx.restore()
    }

    // The single drawing surface.
    drawCells(ctx, cellsRef.current)

    // Dim the decorative margin so it reads as "outside the grid".
    if (margin > 0) {
      ctx.fillStyle = 'rgba(6,9,16,0.38)'
      ctx.fillRect(0, 0, cssWidth, iy)
      ctx.fillRect(0, iy + ih, cssWidth, cssHeight - (iy + ih))
      ctx.fillRect(0, iy, ix, ih)
      ctx.fillRect(ix + iw, iy, cssWidth - (ix + iw), ih)
    }

    // Floating fragment being moved.
    if (floating) {
      for (let ly = 0; ly < floating.rows; ly++) {
        for (let lx = 0; lx < floating.cols; lx++) {
          const value = floating.data[ly * floating.cols + lx]
          if (value < 0 || value >= palette.length) continue
          ctx.fillStyle = palette[value]
          ctx.fillRect(
            (floating.x + lx) * cellSize,
            (floating.y + ly) * cellSize,
            cellSize,
            cellSize
          )
        }
      }
      ctx.strokeStyle = 'rgba(56,225,255,0.9)'
      ctx.lineWidth = 1.5
      ctx.setLineDash([5, 3])
      ctx.strokeRect(
        floating.x * cellSize + 0.5,
        floating.y * cellSize + 0.5,
        floating.cols * cellSize - 1,
        floating.rows * cellSize - 1
      )
      ctx.setLineDash([])
    }

    // Grid lines.
    if (cellSize >= 5) {
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = 0; x <= totalCols; x++) {
        const px = Math.min(cssWidth - 0.5, x * cellSize + 0.5)
        ctx.moveTo(px, 0)
        ctx.lineTo(px, cssHeight)
      }
      for (let y = 0; y <= totalRows; y++) {
        const py = Math.min(cssHeight - 0.5, y * cellSize + 0.5)
        ctx.moveTo(0, py)
        ctx.lineTo(cssWidth, py)
      }
      ctx.stroke()
    }

    // Outline of the exportable area.
    if (margin > 0) {
      ctx.strokeStyle = 'rgba(56,225,255,0.75)'
      ctx.lineWidth = 1.5
      ctx.setLineDash([6, 4])
      ctx.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1)
      ctx.setLineDash([])
    }

    // Selection preview.
    if (selRect) {
      const x0 = Math.min(selRect.x0, selRect.x1) * cellSize
      const y0 = Math.min(selRect.y0, selRect.y1) * cellSize
      const w = Math.abs(selRect.x1 - selRect.x0) * cellSize
      const h = Math.abs(selRect.y1 - selRect.y0) * cellSize
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1.5
      ctx.setLineDash([4, 3])
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h)
      ctx.setLineDash([])
    }
    if (selPath && selPath.length > 1) {
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1.5
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.moveTo(selPath[0].x * cellSize, selPath[0].y * cellSize)
      for (let i = 1; i < selPath.length; i++) {
        ctx.lineTo(selPath[i].x * cellSize, selPath[i].y * cellSize)
      }
      ctx.closePath()
      ctx.stroke()
      ctx.setLineDash([])
    }
  }, [
    cellSize,
    cssWidth,
    cssHeight,
    totalCols,
    totalRows,
    margin,
    innerCols,
    innerRows,
    palette,
    referenceImage,
    referenceOpacity,
    cellsRef,
    floating,
    selRect,
    selPath
  ])

  useEffect(() => {
    draw()
  }, [draw, version])

  const eventToCellFraction = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * totalCols
    const y = ((e.clientY - rect.top) / rect.height) * totalRows
    return { x, y }
  }

  const eventToCellIndex = (e: React.PointerEvent<HTMLCanvasElement>): number | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * totalCols)
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * totalRows)
    if (x < 0 || y < 0 || x >= totalCols || y >= totalRows) return null
    return y * totalCols + x
  }

  const pointerInsideFloating = (e: React.PointerEvent<HTMLCanvasElement>, f: Floating): boolean => {
    const p = eventToCellFraction(e)
    return p.x >= f.x && p.x < f.x + f.cols && p.y >= f.y && p.y < f.y + f.rows
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current
    if (!canvas) return

    // A floating fragment: drag it from inside, drop it by clicking outside.
    if (floating) {
      if (!pointerInsideFloating(e, floating)) {
        e.preventDefault()
        onDropFloating()
        return
      }
      const p = eventToCellFraction(e)
      dragFloatRef.current = {
        active: true,
        startX: p.x,
        startY: p.y,
        origX: floating.x,
        origY: floating.y
      }
      e.preventDefault()
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        /* best-effort */
      }
      canvas.style.cursor = 'grabbing'
      return
    }

    if (panning) {
      const stage = stageRef.current
      if (!stage) return
      e.preventDefault()
      panRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        left: stage.scrollLeft,
        top: stage.scrollTop
      }
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        /* best-effort */
      }
      canvas.style.cursor = 'grabbing'
      return
    }

    if (tool === 'select') {
      const p = eventToCellFraction(e)
      e.preventDefault()
      selRef.current = {
        active: true,
        mode: selectShape,
        startX: p.x,
        startY: p.y,
        curX: p.x,
        curY: p.y,
        points: [p]
      }
      if (selectShape === 'rect') {
        setSelRect({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
      } else {
        setSelPath([p])
      }
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        /* best-effort */
      }
      return
    }

    const index = eventToCellIndex(e)
    if (index === null) return
    e.preventDefault()

    if (tool === 'picker') {
      onPick(index)
      return
    }
    if (tool === 'fill') {
      onFill(index)
      return
    }

    const erase = e.button === 2 || tool === 'erase'
    strokeRef.current = { active: true, erase }
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      /* best-effort */
    }
    onStrokeStart()
    onPaint(index, erase ? EMPTY : selectedColor)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (dragFloatRef.current.active) {
      const p = eventToCellFraction(e)
      const dx = Math.round(p.x - dragFloatRef.current.startX)
      const dy = Math.round(p.y - dragFloatRef.current.startY)
      onMoveFloating(dragFloatRef.current.origX + dx, dragFloatRef.current.origY + dy)
      return
    }

    if (panRef.current.active) {
      const stage = stageRef.current
      if (!stage) return
      stage.scrollLeft = panRef.current.left - (e.clientX - panRef.current.startX)
      stage.scrollTop = panRef.current.top - (e.clientY - panRef.current.startY)
      return
    }

    if (selRef.current.active) {
      const p = eventToCellFraction(e)
      selRef.current.curX = p.x
      selRef.current.curY = p.y
      if (selRef.current.mode === 'rect') {
        setSelRect({
          x0: selRef.current.startX,
          y0: selRef.current.startY,
          x1: p.x,
          y1: p.y
        })
      } else {
        const points = selRef.current.points
        const last = points[points.length - 1]
        if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.15) {
          points.push(p)
          setSelPath(points.slice())
        }
      }
      return
    }

    if (!strokeRef.current.active) return
    const index = eventToCellIndex(e)
    if (index === null) return
    onPaint(index, strokeRef.current.erase ? EMPTY : selectedColor)
  }

  const endStroke = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const canvas = canvasRef.current

    if (dragFloatRef.current.active) {
      dragFloatRef.current.active = false
      try {
        canvas?.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      if (canvas) canvas.style.cursor = 'move'
      return
    }

    if (panRef.current.active) {
      panRef.current.active = false
      try {
        canvas?.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      if (canvas) canvas.style.cursor = 'grab'
      return
    }

    if (selRef.current.active) {
      const sel = selRef.current
      sel.active = false
      try {
        canvas?.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }

      if (sel.mode === 'rect') {
        const mask = rectMask(
          totalCols,
          totalRows,
          Math.floor(sel.startX),
          Math.floor(sel.startY),
          Math.floor(sel.curX),
          Math.floor(sel.curY)
        )
        setSelRect(null)
        onLiftSelection(mask)
      } else {
        setSelPath(null)
        if (sel.points.length >= 3) {
          onLiftSelection(polygonMask(totalCols, totalRows, sel.points))
        }
      }
      return
    }

    if (!strokeRef.current.active) return
    strokeRef.current.active = false
    try {
      canvas?.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    onStrokeEnd()
  }

  const cursor = flyingCursor(tool, floating, panning)

  return (
    <div className="canvas-viewport">
      <div
        className="canvas-stage"
        ref={stageRef}
        onPointerDown={(e) => {
          // Clicking the empty workspace outside the canvas also drops the fragment.
          if (floating && e.target === e.currentTarget) onDropFloating()
        }}
      >
        <canvas
          ref={canvasRef}
          className="pixel-canvas"
          style={{ width: cssWidth || 1, height: cssHeight || 1, cursor }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>

      <div className="canvas-hint">
        {floating
          ? 'Arrastra el fragmento · flechas: 1 celda · clic fuera para colocarlo · Enter coloca · Esc cancela'
          : 'Ctrl+rueda: zoom · Espacio: mover vista'}
      </div>

      <div className="zoom-controls">
        <button className="zoom-btn" onClick={() => zoomTo(zoom / 1.25)} title="Alejar">
          −
        </button>
        <button className="zoom-value" onClick={() => zoomTo(1)} title="Ajustar a pantalla">
          {Math.round(zoom * 100)}%
        </button>
        <button className="zoom-btn" onClick={() => zoomTo(zoom * 1.25)} title="Acercar">
          +
        </button>
      </div>
    </div>
  )
}

function flyingCursor(tool: Tool, floating: Floating | null, panning: boolean): string {
  if (floating) return 'move'
  if (panning) return 'grab'
  if (tool === 'select' || tool === 'picker') return 'crosshair'
  if (tool === 'fill') return 'copy'
  return 'cell'
}

import React, { useEffect, useRef, useState } from 'react'

interface PhotoPanelProps {
  image: HTMLImageElement | null
  pickMode: boolean
  onPick: (r: number, g: number, b: number) => void
}

const MAX_HEIGHT = 240

/**
 * Always-visible preview of the source photo. It doubles as a color picker:
 * when `pickMode` is on, clicking samples the displayed pixel and reports its
 * RGB value.
 */
export default function PhotoPanel({ image, pickMode, onPick }: PhotoPanelProps): React.JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      setWidth(entries[0].contentRect.width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !image || width <= 0) return

    const ratio = image.naturalHeight / image.naturalWidth || 1
    let w = Math.max(1, Math.round(width))
    let h = Math.max(1, Math.round(w * ratio))
    if (h > MAX_HEIGHT) {
      h = MAX_HEIGHT
      w = Math.max(1, Math.round(h / ratio))
    }

    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    ctx.clearRect(0, 0, w, h)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, w, h)
  }, [image, width])

  const handlePick = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (!pickMode) return
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return

    const x = Math.max(
      0,
      Math.min(canvas.width - 1, Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width))
    )
    const y = Math.max(
      0,
      Math.min(canvas.height - 1, Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height))
    )

    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    const d = ctx.getImageData(x, y, 1, 1).data
    if (d[3] < 8) return
    onPick(d[0], d[1], d[2])
  }

  return (
    <div className="photo-panel" ref={wrapRef}>
      {image ? (
        <canvas
          ref={canvasRef}
          className={`photo-canvas${pickMode ? ' picking' : ''}`}
          onPointerDown={handlePick}
        />
      ) : (
        <div className="photo-empty">Sin foto</div>
      )}
    </div>
  )
}

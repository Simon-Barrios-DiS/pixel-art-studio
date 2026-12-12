// Browser-side image helpers: loading a File, and downscaling a source image
// into ImageData for palette extraction or for sampling onto the pixel grid.

export interface LoadedImage {
  image: HTMLImageElement
  url: string
}

export function loadImageFromFile(file: File): Promise<LoadedImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => resolve({ image, url })
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo cargar la imagen'))
    }
    image.src = url
  })
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/** Downscales the image to at most `maxDim` on its longest side. */
export function imageDataFromImage(img: HTMLImageElement, maxDim = 256): ImageData {
  const longest = Math.max(img.naturalWidth, img.naturalHeight) || 1
  const scale = Math.min(1, maxDim / longest)
  const width = Math.max(1, Math.round(img.naturalWidth * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))

  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Contexto 2D no disponible')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height)
}

/** Samples the image onto an exact cols x rows ImageData grid. */
export function sampleImageToGrid(img: HTMLImageElement, cols: number, rows: number): ImageData {
  const canvas = createCanvas(cols, rows)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Contexto 2D no disponible')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, cols, rows)
  return ctx.getImageData(0, 0, cols, rows)
}

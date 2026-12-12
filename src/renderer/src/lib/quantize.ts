// Palette extraction. Pure functions operating on raw ImageData so the
// algorithm is easy to test and reuse. Pipeline:
//   median cut (deterministic seed) -> k-means refinement in CIELAB
//   -> dedupe near-identical colors -> logical sort.
import {
  hexToRgb,
  labDistanceSq,
  rgbToHex,
  rgbToLab,
  sortPalette,
  type Lab,
  type RGB
} from './color'

const MAX_SAMPLES = 40000

function averageColor(pixels: RGB[]): RGB {
  let r = 0
  let g = 0
  let b = 0
  for (const p of pixels) {
    r += p[0]
    g += p[1]
    b += p[2]
  }
  const n = pixels.length || 1
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]
}

function medianCut(pixels: RGB[], k: number): RGB[] {
  if (pixels.length === 0) return []

  const boxes: RGB[][] = [pixels.slice()]

  while (boxes.length < k) {
    let targetIndex = -1
    let bestRange = -1
    let bestChannel = 0

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i]
      if (box.length < 2) continue
      for (let c = 0; c < 3; c++) {
        let lo = 255
        let hi = 0
        for (const p of box) {
          if (p[c] < lo) lo = p[c]
          if (p[c] > hi) hi = p[c]
        }
        const range = hi - lo
        if (range > bestRange) {
          bestRange = range
          targetIndex = i
          bestChannel = c
        }
      }
    }

    if (targetIndex === -1) break

    const sorted = boxes[targetIndex].slice().sort((x, y) => x[bestChannel] - y[bestChannel])
    const mid = sorted.length >> 1
    if (mid === 0) break
    boxes.splice(targetIndex, 1, sorted.slice(0, mid), sorted.slice(mid))
  }

  return boxes.filter((b) => b.length > 0).map(averageColor)
}

function kmeansRefine(pixels: RGB[], seed: RGB[], iterations = 6): RGB[] {
  if (seed.length === 0) return seed

  const pixelLabs = pixels.map((p) => rgbToLab(p[0], p[1], p[2]))
  let centroids: Lab[] = seed.map((c) => rgbToLab(c[0], c[1], c[2]))
  let current: RGB[] = seed.map((c) => [c[0], c[1], c[2]])

  for (let it = 0; it < iterations; it++) {
    const sums = current.map(() => ({ r: 0, g: 0, b: 0, n: 0 }))

    for (let i = 0; i < pixels.length; i++) {
      const pl = pixelLabs[i]
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < centroids.length; c++) {
        const d = labDistanceSq(pl, centroids[c])
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      const s = sums[best]
      const p = pixels[i]
      s.r += p[0]
      s.g += p[1]
      s.b += p[2]
      s.n++
    }

    current = current.map((c, i): RGB => {
      const s = sums[i]
      if (s.n === 0) return c
      return [Math.round(s.r / s.n), Math.round(s.g / s.n), Math.round(s.b / s.n)]
    })
    centroids = current.map((c) => rgbToLab(c[0], c[1], c[2]))
  }

  return current
}

function dedupe(colors: RGB[]): RGB[] {
  const out: RGB[] = []
  const labs: Lab[] = []
  for (const c of colors) {
    const lab = rgbToLab(c[0], c[1], c[2])
    const tooClose = labs.some((existing) => labDistanceSq(existing, lab) < 6)
    if (!tooClose) {
      out.push(c)
      labs.push(lab)
    }
  }
  return out
}

/** Extracts up to `k` colors from ImageData and returns sorted hex strings. */
export function extractPalette(imageData: ImageData, k = 16): string[] {
  const { data, width, height } = imageData
  const total = width * height
  const stride = Math.max(1, Math.ceil(total / MAX_SAMPLES))

  const samples: RGB[] = []
  for (let i = 0; i < total; i += stride) {
    const o = i * 4
    if (data[o + 3] < 8) continue
    samples.push([data[o], data[o + 1], data[o + 2]])
  }

  if (samples.length === 0) return []

  let centers = medianCut(samples, k)
  centers = kmeansRefine(samples, centers, 6)
  centers = dedupe(centers)

  const hexes = centers.map((c) => rgbToHex(c[0], c[1], c[2]))
  return sortPalette(hexes)
}

/** Precomputes Lab values for a palette (build once, reuse per pixel). */
export function buildLabCache(palette: string[]): Lab[] {
  return palette.map((hex) => {
    const [r, g, b] = hexToRgb(hex)
    return rgbToLab(r, g, b)
  })
}

/** Returns the index of the perceptually closest palette entry. */
export function nearestIndex(lab: Lab, cache: Lab[]): number {
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < cache.length; i++) {
    const d = labDistanceSq(lab, cache[i])
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

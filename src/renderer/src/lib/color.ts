// Color helpers: sRGB <-> Lab (perceptual distance), HSL (logical ordering),
// and hex conversion. All colors are plain 0-255 RGB unless stated otherwise.

export type RGB = [number, number, number]

export interface Lab {
  L: number
  a: number
  b: number
}

export interface HSL {
  h: number // 0-360
  s: number // 0-1
  l: number // 0-1
}

export function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n)
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number): string => clamp255(v).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const num = parseInt(full, 16)
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

function srgbToLinear(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

const XN = 0.95047
const YN = 1.0
const ZN = 1.08883

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
}

export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = srgbToLinear(r)
  const G = srgbToLinear(g)
  const B = srgbToLinear(b)

  const x = R * 0.4124 + G * 0.3576 + B * 0.1805
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722
  const z = R * 0.0193 + G * 0.1192 + B * 0.9505

  const fx = labF(x / XN)
  const fy = labF(y / YN)
  const fz = labF(z / ZN)

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz)
  }
}

export function labDistanceSq(a: Lab, b: Lab): number {
  const dL = a.L - b.L
  const da = a.a - b.a
  const db = a.b - b.b
  return dL * dL + da * da + db * db
}

export function rgbToHsl(r: number, g: number, b: number): HSL {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2

  if (max === min) {
    return { h: 0, s: 0, l }
  }

  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)

  let h: number
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0)
  } else if (max === gn) {
    h = (bn - rn) / d + 2
  } else {
    h = (rn - gn) / d + 4
  }
  h /= 6

  return { h: h * 360, s, l }
}

/**
 * Sorts a palette into a "logical" reading order: neutral greys first from dark
 * to light, then chromatic colors grouped by hue (30° buckets) and ordered by
 * lightness within each hue.
 */
export function sortPalette(hexes: string[]): string[] {
  const entries = hexes.map((hex) => {
    const [r, g, b] = hexToRgb(hex)
    const hsl = rgbToHsl(r, g, b)
    return { hex, ...hsl }
  })

  const greys = entries.filter((e) => e.s < 0.12).sort((a, b) => a.l - b.l)
  const chromatic = entries
    .filter((e) => e.s >= 0.12)
    .map((e) => ({ ...e, bin: Math.round(e.h / 30) % 12 }))
    .sort((a, b) => (a.bin === b.bin ? a.l - b.l : a.bin - b.bin))

  return [...greys, ...chromatic].map((e) => e.hex)
}

/**
 * Sorts by packed hex value, descending: #FFFFFF (white) first, #000000 (black)
 * last. Useful as a neutral, predictable ordering of the palette.
 */
export function sortPaletteByHex(hexes: string[]): string[] {
  return hexes
    .map((hex) => ({ hex, value: parseInt(hex.replace('#', ''), 16) || 0 }))
    .sort((a, b) => b.value - a.value)
    .map((e) => e.hex)
}

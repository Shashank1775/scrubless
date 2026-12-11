import type { Bounds } from '../data/types'

export type Pt = [number, number]

/** Fit map bounds into w x h px. Usual minimap orientation: screen right = game +y, screen up = game +x. */
export function projection(b: Bounds, w: number, h: number) {
  const s = Math.min(w / (b.maxY - b.minY), h / (b.maxX - b.minX))
  return {
    width: (b.maxY - b.minY) * s,
    height: (b.maxX - b.minX) * s,
    scale: s, // px per cm
    toScreen: (x: number, y: number): Pt => [(y - b.minY) * s, (b.maxX - x) * s],
    toGame: (u: number, v: number): Pt => [b.maxX - v / s, b.minY + u / s],
  }
}
export type Projection = ReturnType<typeof projection>

/** Even-odd ray cast. Point and polygon in game cm. */
export function pointInPolygon(x: number, y: number, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

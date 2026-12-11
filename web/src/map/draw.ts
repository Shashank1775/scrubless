// Canvas drawing shared by the map and the reel: plate sizing, the data-drawn floor, callouts and per-kind glyphs.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Bounds, Floor, GameEvent, Kind, MapData, Side } from '../data/types'
import { projection, type Projection } from '../lib/geo'

export const DPR = window.devicePixelRatio || 1
export const TAU = Math.PI * 2

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
const tokens = new Map<string, number[]>()

/** A theme.css '#rrggbb' color token as [r, g, b]: canvas cannot read CSS variables. */
export function rgb(token: string): number[] {
  let c = tokens.get(token)
  if (!c) {
    const v = css(token)
    c = [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16))
    tokens.set(token, c)
  }
  return c
}
export const paint = (token: string, a = 1) => `rgba(${rgb(token)},${a})`
export const SIDE_TOKEN: Record<Side, string> = { att: '--att', def: '--def' }
export const mix = (a: number[], b: number[], f: number) => a.map((x, k) => x + (b[k] - x) * f)

let body = ''
export const labelFont = (px: number) => `500 ${px}px ${(body ||= css('--font-body'))}`

/** A canvas centered in `box`, fitted to the map bounds, DPR-crisp. Spread canvasProps on the <canvas>. */
export function useFitCanvas(bounds: Bounds) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState<[number, number]>([0, 0])
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize([e.contentRect.width, e.contentRect.height]))
    ro.observe(box.current!)
    document.fonts.load(labelFont(11)).then(() => setSize((s) => [s[0], s[1]])) // redraw once the label font is in
    return () => ro.disconnect()
  }, [])
  const proj = useMemo(() => {
    const [w, h] = size
    // Grow the bounds to the box's shape (plus a 3% rim) so the map sits centered and edge dots and labels stay on canvas.
    const m = 0.03 * Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
    const dx = bounds.maxX - bounds.minX + 2 * m
    const dy = bounds.maxY - bounds.minY + 2 * m
    const s = Math.min(w / dy, h / dx)
    if (!s) return projection(bounds, 0, 0)
    const ex = m + (h / s - dx) / 2
    const ey = m + (w / s - dy) / 2
    return projection({ minX: bounds.minX - ex, maxX: bounds.maxX + ex, minY: bounds.minY - ey, maxY: bounds.maxY + ey }, w, h)
  }, [bounds, size])
  const canvasProps = {
    ref: canvas,
    width: Math.round(proj.width * DPR),
    height: Math.round(proj.height * DPR),
    style: { position: 'absolute', inset: 0, margin: 'auto', width: proj.width, height: proj.height } as const,
  }
  return { box, canvas, proj, canvasProps }
}

/** Reset the transform to CSS pixels and clear. */
export function begin(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0)
  ctx.clearRect(0, 0, c.width, c.height)
  return ctx
}

/** Paint an nx * ny grid of game cells (index ix * ny + iy, as Floor.v) into an offscreen image in screen orientation. */
export function raster(nx: number, ny: number, color: (i: number) => number[] | null) {
  const c = document.createElement('canvas')
  c.width = ny
  c.height = nx
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(ny, nx)
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      const rgba = color(ix * ny + iy)
      if (rgba) img.data.set(rgba, ((nx - 1 - ix) * ny + iy) * 4) // screen up = +x
    }
  }
  ctx.putImageData(img, 0, 0)
  return c
}

/** Draw a raster() image whose cell (0, 0) starts at game (minX, minY). */
export function drawRaster(ctx: CanvasRenderingContext2D, proj: Projection, img: HTMLCanvasElement, minX: number, minY: number, cell: number) {
  const [u, v] = proj.toScreen(minX + img.height * cell, minY)
  ctx.drawImage(img, u, v, img.width * cell * proj.scale, img.height * cell * proj.scale)
}

const floors = new WeakMap<Floor, HTMLCanvasElement>()

/** 3x3 dilation (any neighbour set) or erosion (all set) of a 0/1 cell mask; outside the grid is empty. */
function morph(m: Uint8Array, nx: number, ny: number, dilate: boolean) {
  const out = new Uint8Array(m.length)
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      let set = !dilate
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const jx = ix + dx
          const jy = iy + dy
          const on = jx >= 0 && jy >= 0 && jx < nx && jy < ny && m[jx * ny + jy] === 1
          if (on === dilate) set = dilate
        }
      }
      out[ix * ny + iy] = set ? 1 : 0
    }
  }
  return out
}

/** Visited cells, closed over 1-cell holes, in --floor (a little brighter where players spend time); the outer ring in --floor-edge reads as walls. */
function floorImage(f: Floor) {
  let img = floors.get(f)
  if (!img) {
    const { nx, ny, v } = f
    const walk = morph(morph(Uint8Array.from(v, (x) => (x > 0 ? 1 : 0)), nx, ny, true), nx, ny, false)
    const inner = morph(walk, nx, ny, false)
    const base = rgb('--floor')
    const edge = rgb('--floor-edge')
    img = raster(nx, ny, (i) => (walk[i] ? [...(inner[i] ? mix(base, edge, (v[i] / 255) * 0.4) : edge), 255] : null))
    floors.set(f, img)
  }
  return img
}

export function drawFloor(ctx: CanvasRenderingContext2D, d: MapData, proj: Projection) {
  drawRaster(ctx, proj, floorImage(d.floor), d.floor.minX, d.floor.minY, d.floor.cell)
}

export function drawCallouts(ctx: CanvasRenderingContext2D, d: MapData, proj: Projection) {
  ctx.font = labelFont(11)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = paint('--slate', 0.75)
  ctx.fillStyle = paint('--paper', 0.5)
  for (const c of d.callouts) {
    const [u, v] = proj.toScreen(c.x, c.y)
    ctx.strokeText(c.name, u, v)
    ctx.fillText(c.name, u, v)
  }
}

const FILLED: Kind[] = ['placeable', 'plant', 'kill']

function shape(kind: Kind, u: number, v: number, r: number) {
  const p = new Path2D()
  const ray = (a: number, r0: number, r1: number) => {
    p.moveTo(u + Math.cos(a) * r0, v + Math.sin(a) * r0)
    p.lineTo(u + Math.cos(a) * r1, v + Math.sin(a) * r1)
  }
  switch (kind) {
    case 'placeable': p.rect(u - r * 0.8, v - r * 0.8, r * 1.6, r * 1.6); break
    case 'plant': p.moveTo(u, v - r * 1.2); p.lineTo(u + r, v); p.lineTo(u, v + r * 1.2); p.lineTo(u - r, v); p.closePath(); break
    case 'kill': p.moveTo(u, v - r); p.lineTo(u + r, v + r * 0.8); p.lineTo(u - r, v + r * 0.8); p.closePath(); break
    case 'smoke': p.arc(u, v, r * 1.8, 0, TAU); break
    case 'recon': p.arc(u, v, r, 0, TAU); p.moveTo(u + r * 0.3, v); p.arc(u, v, r * 0.3, 0, TAU); break
    case 'first_contact': p.arc(u, v, r * 0.9, 0, TAU); break
    case 'flash': for (let k = 0; k < 8; k++) ray((k * TAU) / 8, r * 0.35, r * 1.2); break
    case 'death': ray(TAU / 8, -r, r); ray((3 * TAU) / 8, -r, r); break
    case 'op_hold': p.arc(u, v, r, 0, TAU); for (let k = 0; k < 4; k++) ray((k * TAU) / 4, r * 0.5, r * 1.5); break
  }
  return p
}

/** One glyph per event kind, legible on slate and on heat (dark halo). */
export function glyph(ctx: CanvasRenderingContext2D, kind: Kind, u: number, v: number, token: string, a = 1, r = 5) {
  const p = shape(kind, u, v, r)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 4
  ctx.strokeStyle = paint('--slate', a * 0.8)
  ctx.stroke(p)
  ctx.lineWidth = 1.75
  if (kind === 'smoke') {
    ctx.fillStyle = paint(token, a * 0.3)
    ctx.fill(p)
  }
  if (FILLED.includes(kind)) {
    ctx.fillStyle = paint(token, a)
    ctx.fill(p)
  } else {
    ctx.strokeStyle = paint(token, a)
    ctx.stroke(p)
  }
}

/** An event's glyph at its position, with a short aim ray when the cast has one. */
export function drawEvent(ctx: CanvasRenderingContext2D, proj: Projection, e: GameEvent, token: string, a = 1, r = 5) {
  const [u, v] = proj.toScreen(e.x, e.y)
  if (e.aim) {
    ctx.lineWidth = 1.5
    ctx.strokeStyle = paint(token, a * 0.8)
    ctx.beginPath()
    ctx.moveTo(u, v)
    ctx.lineTo(u + e.aim[1] * r * 4, v - e.aim[0] * r * 4) // screen right = +y, up = +x
    ctx.stroke()
  }
  glyph(ctx, e.kind, u, v, token, a, r)
}

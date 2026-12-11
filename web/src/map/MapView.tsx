// Map plate: data-drawn floorplan, heat of the chosen event type, and a telestrator lasso that counts it with evidence.
import { useEffect, useId, useMemo, useState, type PointerEvent } from 'react'
import { EVENT_TYPES, type Clip, type Dataset, type EventTypeId, type GameEvent } from '../data/types'
import { dateSpan, mapName, pct, plural, sideRounds } from '../lib/format'
import { pointInPolygon, type Pt } from '../lib/geo'
import { evidence, inScope, leagueOf, type Scope } from '../lib/stats'
import { CiStrip, GradeMark } from '../board/TendencyList'
import { begin, drawCallouts, drawEvent, drawFloor, drawRaster, mix, paint, raster, rgb, SIDE_TOKEN, useFitCanvas } from './draw'
import './map.css'

interface MapViewProps {
  data: Dataset
  scope: Scope // board filters: team (null = league), side, player, agent, patch, time window
  baseline: string // 'league', or 'featured matches' in the judge excerpt
  highlight: GameEvent[] // events behind the selected tendency card, drawn on top
  onPlay: (clips: Clip[], title: string) => void
}

const HEAT_CELL = 120 // cm

/** Event density on 1.2 m cells with a 3x3 binomial blur: --mark, alpha rising with sqrt density, peaks blending toward --heat-peak. */
function heatImage(d: Dataset, events: GameEvent[]) {
  if (!events.length) return null
  const b = d.bounds
  const nx = Math.ceil((b.maxX - b.minX) / HEAT_CELL)
  const ny = Math.ceil((b.maxY - b.minY) / HEAT_CELL)
  const raw = new Float32Array(nx * ny)
  for (const e of events) {
    const ix = Math.floor((e.x - b.minX) / HEAT_CELL)
    const iy = Math.floor((e.y - b.minY) / HEAT_CELL)
    if (ix >= 0 && ix < nx && iy >= 0 && iy < ny) raw[ix * ny + iy]++
  }
  const g = new Float32Array(nx * ny)
  let max = 0
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      let s = 0
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const jx = ix + dx
          const jy = iy + dy
          if (jx >= 0 && jx < nx && jy >= 0 && jy < ny) s += raw[jx * ny + jy] * (2 - Math.abs(dx)) * (2 - Math.abs(dy))
        }
      }
      g[ix * ny + iy] = s / 16
      max = Math.max(max, s / 16)
    }
  }
  const lo = rgb('--mark')
  const hi = rgb('--heat-peak')
  return raster(nx, ny, (i) => {
    const a = Math.sqrt(g[i] / max)
    return a < 0.08 ? null : [...mix(lo, hi, Math.max(0, (a - 0.65) / 0.35)), 230 * a]
  })
}

/** The most common callout among events: names the drawn area in the reel title. */
function areaOf(events: GameEvent[]) {
  const n = new Map<string, number>()
  for (const e of events) if (e.area) n.set(e.area, (n.get(e.area) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]
}

export function MapView({ data, scope, baseline, highlight, onPlay }: MapViewProps) {
  const { box, canvas, proj, canvasProps } = useFitCanvas(data.bounds)
  const [typeId, setTypeId] = useState<EventTypeId>('placeable')
  const [drawn, setDrawn] = useState<{ on: Dataset; poly: Pt[] } | null>(null)
  const poly = drawn?.on === data ? drawn.poly : null // an area drawn on another map does not carry over
  const setPoly = (p: Pt[] | null) => setDrawn(p && { on: data, poly: p })
  const [draft, setDraft] = useState<Pt[] | null>(null)
  const name = useId()
  const type = EVENT_TYPES.find((t) => t.id === typeId)!

  const heat = useMemo(() => heatImage(data, data.events.filter((e) => type.test(e) && inScope(data, scope, e))), [data, scope, type])

  const result = useMemo(() => {
    if (!poly) return null
    const match = (e: GameEvent) => type.test(e) && pointInPolygon(e.x, e.y, poly)
    const hits = data.events.filter((e) => match(e) && inScope(data, scope, e))
    return { ev: evidence(data, scope, match), base: evidence(data, leagueOf(scope), match), hits, area: areaOf(hits) }
  }, [data, scope, type, poly])

  useEffect(() => {
    const el = canvas.current
    if (!el || !proj.scale) return
    const ctx = begin(el)
    drawFloor(ctx, data, proj)
    if (heat) drawRaster(ctx, proj, heat, data.bounds.minX, data.bounds.minY, HEAT_CELL)
    drawCallouts(ctx, data, proj)
    const pts = draft ?? poly
    const line = new Path2D()
    pts?.forEach(([x, y]) => line.lineTo(...proj.toScreen(x, y)))
    if (poly && !draft) {
      line.closePath()
      ctx.fillStyle = paint('--mark', 0.1)
      ctx.fill(line)
    }
    const a = result && result.hits.length > 300 ? 0.6 : 0.95
    for (const e of result?.hits ?? []) drawEvent(ctx, proj, e, SIDE_TOKEN[e.side], a, 4)
    for (const e of highlight) drawEvent(ctx, proj, e, '--mark')
    if (pts) {
      ctx.lineCap = ctx.lineJoin = 'round'
      ctx.lineWidth = 6
      ctx.strokeStyle = paint('--slate', 0.5)
      ctx.stroke(line)
      ctx.lineWidth = 3
      ctx.strokeStyle = paint('--mark')
      ctx.stroke(line)
    }
  })

  const xy = (e: PointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDraft([proj.toGame(...xy(e))])
  }
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!draft) return
    const [u, v] = xy(e)
    const [lu, lv] = proj.toScreen(...draft[draft.length - 1])
    if (Math.hypot(u - lu, v - lv) >= 4) setDraft([...draft, proj.toGame(u, v)])
  }
  const up = () => {
    if (draft && draft.length > 5) setPoly(draft) // a click or a tiny scribble keeps the current area
    setDraft(null)
  }

  const side = scope.side ? sideRounds(scope.side) : 'rounds'
  const ev = result?.ev
  const base = result?.base
  const showBase = ev && base && base.n !== ev.n // same population (no team or player in scope): nothing to compare
  const what = `${type.label} ${result?.area ? `around ${result.area}` : 'in the drawn area'}`

  return (
    <section
      className="mv plate"
      tabIndex={0}
      aria-label={`${mapName(data.map)} map. Drag on the map to draw an area; Escape clears it.`}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && poly) setPoly(null)
      }}
    >
      <div className="mv-types" role="radiogroup" aria-label="Event type">
        {EVENT_TYPES.map((t) => (
          <label key={t.id}>
            <input type="radio" name={name} value={t.id} checked={t.id === typeId} onChange={() => setTypeId(t.id)} />
            {t.label}
          </label>
        ))}
      </div>

      <div className="mv-fit" ref={box} style={{ aspectRatio: `${data.bounds.maxY - data.bounds.minY} / ${data.bounds.maxX - data.bounds.minX}` }}>
        <canvas
          {...canvasProps}
          role="img"
          aria-label={`${type.label} heat on the ${mapName(data.map)} floorplan`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => setDraft(null)}
        />
      </div>

      <div className="mv-strip" aria-live="polite">
        {!ev || !base ? (
          <p className="mv-hint">Draw around any spot on the map to count {type.label.toLowerCase()} there and play those rounds.</p>
        ) : ev.n === 0 ? (
          <p className="mv-hint">No {side} match these filters on this map.</p>
        ) : (
          <>
            <div className="mv-head">
              <p className="mv-what">
                {what}
                {!scope.team && ', all teams'}
              </p>
              <p className="mv-count">
                {ev.k} of {ev.n} <span>{side}</span>
              </p>
            </div>

            <div className="mv-rate">
              <p className="mv-p">{pct(ev.p)}</p>
              <CiStrip
                className="mv-ci"
                ev={ev}
                base={showBase ? base.p : undefined}
                label={`90% interval ${pct(ev.lo)} to ${pct(ev.hi)}${showBase ? `, ${baseline} ${pct(base.p)}` : ''}`}
              />
              <p className="mv-meta">
                <span>
                  90% range {pct(ev.lo)} to {pct(ev.hi)}
                  {showBase && <>, {baseline} {pct(base.p)} ({base.k}/{base.n})</>}
                </span>
                <span>
                  <GradeMark grade={ev.grade} />
                  {ev.grade} sample, {plural(ev.games, 'map')}, {dateSpan(ev.from, ev.to)}
                </span>
              </p>
            </div>

            <div className="mv-actions">
              <button type="button" className="mv-clear" onClick={() => setPoly(null)}>
                Clear area <kbd>Esc</kbd>
              </button>
              <button
                type="button"
                className="primary"
                disabled={!ev.k}
                onClick={() => onPlay(ev.clips, what)}
              >
                Play {plural(ev.k, 'round')}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

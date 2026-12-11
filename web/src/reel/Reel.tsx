// Evidence reel: back-to-back 2D replays of exactly the rounds behind a number; onion-skin overlays them all.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { loadTracks } from '../data/load'
import { EVENT_TYPES, type Clip, type Dataset, type GameEvent, type GameInfo, type GameTracks, type Kind, type RoundInfo, type RoundTrack } from '../data/types'
import { agentName, clock, date, SIDE_LABEL } from '../lib/format'
import type { Projection } from '../lib/geo'
import { begin, drawCallouts, drawEvent, drawFloor, DPR, glyph, labelFont, paint, SIDE_TOKEN, TAU, useFitCanvas } from '../map/draw'
import { sample } from './sample'
import './reel.css'

interface ReelProps {
  data: Dataset
  teams: Record<string, string> // team id -> name
  clips: Clip[] // played back to back, each focused on clip.t
  title: string
  onClose: () => void
}

const BEFORE = 5 // s of film before the focus moment
const AFTER = 8 // s after it
const FADE = 3 // s an event glyph stays up
const TRAIL = 2 // s of trail behind each dot
const STALE = 2 // s from the nearest snapshot before a dot goes hollow
const SPEEDS = [0.5, 1, 2, 4]
const SHOWN: Kind[] = ['placeable', 'smoke', 'flash', 'recon', 'kill', 'death', 'plant']
const LEGEND = SHOWN.map((k) => [k, EVENT_TYPES.find((t) => t.id === k)!.label] as const)

interface Row {
  clip: Clip
  round: RoundInfo
  game: GameInfo
  events: GameEvent[]
  focus: GameEvent[] // the events at the focus moment
  deaths: Map<string, GameEvent>
  plant?: number
}

const trackOf = (loaded: Record<string, GameTracks>, r: Row): RoundTrack | undefined => loaded[r.game.id]?.[String(r.round.n)]

/** Playable seconds around the focus: [-5, +8], clamped to the round's track (onion-skin keeps the full window). */
function windowOf(r: Row, tr: RoundTrack, onion: boolean): [number, number] {
  if (onion) return [-BEFORE, AFTER]
  const lo = Math.max(-BEFORE, tr.t[0] - r.clip.t)
  return [lo, Math.max(lo, Math.min(AFTER, tr.t[tr.t.length - 1] - r.clip.t))]
}

/** In-game countdown: 0:30 buy phase, 1:40 from freeze end, 0:45 from the plant. */
function roundClock(t: number, plant?: number): [phase: string, time: string] {
  if (t < 0) return ['Buy phase', clock(-t)]
  if (plant !== undefined && t >= plant) return ['Spike planted', clock(Math.max(0, 45 - (t - plant)))]
  return ['Round', clock(Math.max(0, 100 - t))]
}

function drawClip(ctx: CanvasRenderingContext2D, proj: Projection, r: Row, track: RoundTrack, t: number, ghost: boolean) {
  const g = ghost ? 0.3 : 1
  for (const e of r.events) {
    if (SHOWN.includes(e.kind) && e.t <= t && t - e.t < FADE) drawEvent(ctx, proj, e, SIDE_TOKEN[e.side], g * (1 - (t - e.t) / FADE))
  }
  for (const e of r.focus) {
    const [u, v] = proj.toScreen(e.x, e.y)
    const since = t - e.t
    const live = since >= 0 && since < FADE
    ctx.setLineDash(live ? [] : [3, 4])
    ctx.lineWidth = 2
    ctx.strokeStyle = paint('--mark', g * (live ? 1 - since / FADE : 0.5))
    ctx.beginPath()
    ctx.arc(u, v, live ? 12 + since * 6 : 12, 0, TAU)
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.font = labelFont(11)
  ctx.textAlign = 'left'
  for (const pid in track.p) {
    const info = r.game.players[pid]
    const token = SIDE_TOKEN[info?.team === r.round.att ? 'att' : 'def']
    const dead = r.deaths.get(pid)
    if (dead && dead.t <= t) {
      const [u, v] = proj.toScreen(dead.x, dead.y)
      glyph(ctx, 'death', u, v, token, g * 0.7, 3.5)
      continue
    }
    const now = sample(track, pid, t)
    if (!now) continue
    const [u, v] = proj.toScreen(now[0], now[1])
    ctx.lineWidth = 2
    let prev = [u, v]
    for (let k = 1; k <= 8; k++) {
      const s = sample(track, pid, t - (k * TRAIL) / 8)!
      const pt = proj.toScreen(s[0], s[1])
      ctx.strokeStyle = paint(token, g * 0.55 * (1 - k / 8))
      ctx.beginPath()
      ctx.moveTo(prev[0], prev[1])
      ctx.lineTo(pt[0], pt[1])
      ctx.stroke()
      prev = pt
    }
    if (r.round.op.includes(pid)) glyph(ctx, 'op_hold', u, v, token, g * 0.9, 10)
    const stale = now[2] > STALE
    ctx.beginPath()
    ctx.arc(u, v, 6, 0, TAU)
    ctx.fillStyle = paint(token, g * (stale ? 0.25 : 1))
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = stale ? paint(token, g * 0.9) : paint('--slate', g)
    ctx.stroke()
    if (!ghost && info) {
      ctx.lineWidth = 3
      ctx.strokeStyle = paint('--slate', 0.7)
      ctx.fillStyle = paint('--paper', stale ? 0.45 : 0.85)
      ctx.strokeText(agentName(info.agent), u + 9, v - 9)
      ctx.fillText(agentName(info.agent), u + 9, v - 9)
    }
  }
}

function GlyphIcon({ kind }: { kind: Kind }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    glyph(begin(ref.current!), kind, 9, 9, '--paper', 0.85, kind === 'op_hold' ? 4.5 : 4)
  }, [kind])
  return <canvas ref={ref} width={18 * DPR} height={18 * DPR} style={{ width: 18, height: 18 }} aria-hidden="true" />
}

function Teams({ r, name }: { r: Row; name: (id: string) => string }) {
  return (
    <span className="reel-teams">
      <span className="reel-att">{name(r.round.att)}</span> vs <span className="reel-def">{name(r.round.def)}</span>
    </span>
  )
}

export function Reel({ data, teams, clips, title, onClose }: ReelProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const rail = useRef<HTMLOListElement>(null)
  const phaseEl = useRef<HTMLSpanElement>(null)
  const clockEl = useRef<HTMLElement>(null)
  const headEl = useRef<HTMLElement>(null)
  const { box, canvas, proj, canvasProps } = useFitCanvas(data.bounds)
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [speed, setSpeed] = useState(1)
  const [onion, setOnion] = useState(false)
  const [loaded, setLoaded] = useState<Record<string, GameTracks>>({})
  const [error, setError] = useState('')
  const tau = useRef(-BEFORE) // playhead: seconds since the current clip's focus moment
  const win = useRef<[number, number]>([-BEFORE, AFTER])

  const rows = useMemo(() => {
    const byRound = new Map(clips.map((c) => [c.round, [] as GameEvent[]]))
    for (const e of data.events) byRound.get(e.round)?.push(e)
    return clips.map((clip): Row => {
      const round = data.rounds[clip.round]
      const events = byRound.get(clip.round)!
      return {
        clip, round, game: data.games[round.g], events,
        focus: events.filter((e) => e.t === clip.t),
        deaths: new Map(events.filter((e) => e.kind === 'death').map((e) => [e.player, e])),
        plant: events.find((e) => e.kind === 'plant')?.t,
      }
    })
  }, [data, clips])
  const row = rows[i]
  const track = row && trackOf(loaded, row)
  const [lo, hi] = row && track ? windowOf(row, track, onion) : [-BEFORE, AFTER]
  const name = (id: string) => teams[id] ?? id

  useEffect(() => {
    const d = dialog.current!
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])

  useEffect(() => {
    const want = onion ? rows : rows.slice(i, i + 2) // current clip + prefetch the next
    for (const id of new Set(want.map((r) => r.game.id))) {
      loadTracks(data.map, id).then((t) => setLoaded((m) => (m[id] ? m : { ...m, [id]: t })), (e: Error) => setError(e.message))
    }
  }, [data.map, rows, i, onion])

  useEffect(() => {
    rail.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [i])

  useEffect(() => {
    const el = canvas.current
    if (!el || !proj.scale || !row) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const ctx = begin(el)
      drawFloor(ctx, data, proj)
      drawCallouts(ctx, data, proj)
      const tr = trackOf(loaded, row)
      if (tr) {
        const [from, to] = (win.current = windowOf(row, tr, onion))
        if (playing) tau.current += dt * speed
        tau.current = Math.max(from, tau.current)
        if (tau.current > to) {
          if (!playing) tau.current = to
          else if (onion) tau.current = from
          else if (i < rows.length - 1) {
            tau.current = -BEFORE
            setI(i + 1)
            return
          } else {
            tau.current = to
            setPlaying(false)
          }
        }
        if (onion) {
          rows.forEach((r, j) => {
            const other = trackOf(loaded, r)
            if (other && j !== i) drawClip(ctx, proj, r, other, r.clip.t + tau.current, true)
          })
        }
        drawClip(ctx, proj, row, tr, row.clip.t + tau.current, false)
        const [phase, time] = onion
          ? [`${rows.length} rounds aligned on the focus`, `${tau.current < 0 ? '-' : '+'}${Math.abs(tau.current).toFixed(1)} s`]
          : roundClock(row.clip.t + tau.current, row.plant)
        phaseEl.current!.textContent = phase
        clockEl.current!.textContent = time
        headEl.current!.style.left = `${((tau.current - from) / (to - from || 1)) * 100}%`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [canvas, data, proj, rows, row, i, loaded, playing, speed, onion])

  const go = (to: (j: number) => number) => {
    tau.current = -BEFORE
    setI((j) => Math.max(0, Math.min(rows.length - 1, to(j))))
  }
  const toggle = () => {
    if (!playing && tau.current >= win.current[1]) tau.current = win.current[0] // replay from the clip start
    setPlaying((p) => !p)
  }
  const faster = (d: number) => setSpeed((s) => SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(s) + d))])
  const keys: Record<string, () => void> = {
    ' ': toggle,
    arrowleft: () => go((j) => j - 1),
    arrowright: () => go((j) => j + 1),
    arrowup: () => faster(1),
    arrowdown: () => faster(-1),
    o: () => setOnion((o) => !o),
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const act = keys[e.key.toLowerCase()]
    if (!act || e.metaKey || e.ctrlKey || e.altKey) return
    e.preventDefault() // also stops Space from clicking the focused button
    act()
  }

  return (
    <dialog
      ref={dialog}
      className="reel plate"
      aria-label={title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => {
        if (e.key === ' ') e.preventDefault()
      }}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <header className="reel-head">
        <div>
          <h2>{title}</h2>
          {row && (
            <p className="reel-meta">
              <span>
                Clip {i + 1} of {rows.length}
              </span>
              <span>Round {row.round.n}</span>
              <Teams r={row} name={name} />
              <span>{date(row.game.date)}</span>
              {row.game.hz === 1 && (
                <span className="reel-badge" title="This event's cast positions come from 1 frame per second, so cast spots are less precise">
                  1 Hz source
                </span>
              )}
            </p>
          )}
        </div>
        <button type="button" onClick={onClose}>
          Close <kbd>Esc</kbd>
        </button>
      </header>

      <div className="reel-stage" ref={box}>
        <canvas {...canvasProps} role="img" aria-label={row ? `Replay of round ${row.round.n}` : 'Replay'} />
        {(!row || !track) && <p className="reel-status">{!row ? 'No rounds to play.' : error || 'Loading positions'}</p>}
      </div>

      <div className="reel-deck">
        <p className="reel-clock">
          <span ref={phaseEl}>Round</span>
          <strong ref={clockEl}>-</strong>
        </p>
        <div className="reel-progress" aria-hidden="true">
          <b style={{ left: `${((0 - lo) / (hi - lo || 1)) * 100}%` }} />
          <i ref={headEl} />
        </div>
        <div className="reel-buttons">
          <button type="button" onClick={() => go((j) => j - 1)}>
            Previous <kbd>←</kbd>
          </button>
          <button type="button" className="reel-play primary" onClick={toggle}>
            {playing ? 'Pause' : 'Play'} <kbd>Space</kbd>
          </button>
          <button type="button" onClick={() => go((j) => j + 1)}>
            Next <kbd>→</kbd>
          </button>
          <button type="button" onClick={() => faster(-1)}>
            Slower <kbd>↓</kbd>
          </button>
          <output className="reel-speed" aria-label="Speed">
            {speed}×
          </output>
          <button type="button" onClick={() => faster(1)}>
            Faster <kbd>↑</kbd>
          </button>
          <button type="button" aria-pressed={onion} onClick={() => setOnion((o) => !o)}>
            Onion skin <kbd>O</kbd>
          </button>
        </div>
      </div>

      <aside className="reel-rail" aria-label="Rounds in this reel">
        <ol ref={rail}>
          {rows.map((r, j) => {
            const [phase, time] = roundClock(r.clip.t, r.plant)
            return (
              <li key={j}>
                <button type="button" aria-current={j === i} onClick={() => go(() => j)}>
                  <strong>Round {r.round.n}</strong>
                  <span>{date(r.game.date)}</span>
                  <Teams r={r} name={name} />
                  <span className="reel-focus">
                    Focus {time}
                    {phase !== 'Round' && `, ${phase.toLowerCase()}`}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
        <div className="reel-legend">
          <ul>
            <li className="reel-att">{SIDE_LABEL.att}</li>
            <li className="reel-def">{SIDE_LABEL.def}</li>
            {LEGEND.map(([k, label]) => (
              <li key={k}>
                <GlyphIcon kind={k} /> {label}
              </li>
            ))}
            <li>
              <GlyphIcon kind="op_hold" /> Operator holder
            </li>
          </ul>
          <p>
            Positions come from game events, not continuous tracking: dots glide straight between updates and
            fade after {STALE} s without one.
          </p>
        </div>
      </aside>
    </dialog>
  )
}

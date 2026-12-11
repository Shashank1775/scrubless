import type { Clip, Side } from '../data/types'
import { dateSpan, pct, plural, sideRounds } from '../lib/format'
import { GRADE_RULES, type Evidence, type Grade } from '../lib/stats'
import { SHOWN_FROM, type Tendency } from './tendencies'
import './board.css'

interface Props {
  heading: string
  items: Tendency[]
  pop: Evidence
  side: Side
  baseline: string // what the tick compares against: 'league', or 'featured matches' in the judge excerpt
  empty: string
  selected?: Tendency
  onSelect: (id: string | null) => void
  onPlay: (clips: Clip[], title: string) => void
}

// Plain-language reading of lib/stats grade().
const GRADES: [Grade, string][] = [
  ...GRADE_RULES.map((r): [Grade, string] => [r.grade, `${r.n}+ rounds and a 90% CI at most ${r.width} points wide`]),
  ['thin', 'Fewer rounds or a wider interval: treat as a lead, not a read'],
]

export function TendencyList({ heading, items, pop, side, baseline, empty, selected, onSelect, onPlay }: Props) {
  const play = (t: Tendency) => onPlay(t.ev.clips, t.sentence)
  return (
    <section className="board" aria-labelledby="board-heading">
      <header className="board-head">
        <h2 id="board-heading">{heading}</h2>
        {pop.n > 0 && <p className="board-pop">{pop.n} {sideRounds(side)}, {plural(pop.games, 'map')}, {dateSpan(pop.from, pop.to)}</p>}
        <div className="board-key">
          <span className="key-scale" aria-hidden="true"><span>0%</span><span>100%</span></span>
          <span className="key-item"><span className={`key-ci side-${side}`} aria-hidden="true" />90% CI</span>
          <span className="key-item"><span className="key-base" aria-hidden="true" />{baseline}</span>
          {GRADES.map(([g, why]) => <span key={g} className="key-item" title={why}><GradeMark grade={g} />{g}</span>)}
        </div>
      </header>
      {pop.n === 0 || items.length === 0 ? (
        <p className="board-empty">{pop.n ? `No habit shows up in at least ${SHOWN_FROM.k} rounds and ${pct(SHOWN_FROM.p)} of rounds with these filters. Widen the round time or clear a filter.` : empty}</p>
      ) : (
        <ol
          className="tendencies"
          onKeyDown={(e) => {
            if (e.key.toLowerCase() !== 'p' || e.metaKey || e.ctrlKey || e.altKey || !selected?.ev.k) return
            e.preventDefault()
            play(selected)
          }}
        >
          {items.map((t) => {
            const on = t === selected
            return (
              <li key={t.id} className={on ? 'tendency is-on' : 'tendency'}>
                <button type="button" className="tendency-pick" aria-pressed={on} onClick={() => onSelect(on ? null : t.id)}>
                  <span className="tendency-kind">{t.title}</span>
                  <span className="tendency-says">{t.sentence}</span>
                  <span className="tendency-num">
                    <span className="tendency-kn"><b>{t.ev.k}</b>/{t.ev.n}</span>
                    <span className="tendency-grade"><GradeMark grade={t.ev.grade} />{t.ev.grade}</span>
                  </span>
                  <CiStrip className={`strip side-${side}`} ev={t.ev} base={t.base.p} />
                  <span className="tendency-meta">
                    <span>{pct(t.ev.p)}, CI {pct(t.ev.lo)}–{pct(t.ev.hi)}, {baseline} {pct(t.base.p)}</span>
                    <span>{plural(t.ev.games, 'map')}, {dateSpan(t.ev.from, t.ev.to)}</span>
                    <span className="hz" title={`Cast positions from ${t.freshness} frames`}>{t.freshness}</span>
                  </span>
                </button>
                {t.notes.length > 0 && (
                  <dl className="tendency-notes">
                    {t.notes.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                  </dl>
                )}
                <p className="tendency-anti">{t.antiStrat}</p>
                <button type="button" className="play" disabled={!t.ev.k} onClick={() => play(t)}>
                  <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M1 0.5 9.5 5 1 9.5z" fill="currentColor" /></svg>
                  Play {t.ev.k}
                </button>
              </li>
            )
          })}
        </ol>
      )}
      {items.length > 0 && <p className="board-keys"><kbd>Enter</kbd> selects a row, <kbd>P</kbd> plays it</p>}
    </section>
  )
}

/** Forest plot on a 0..100% scale: band = 90% CI, tick = baseline, mark = the rate. Each container class styles it. */
export function CiStrip({ className, ev, base, label }: { className: string; ev: Evidence; base?: number; label?: string }) {
  const at = (x: number) => `${x * 100}%`
  return (
    <span className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <i className="ci-band" style={{ left: at(ev.lo), width: at(ev.hi - ev.lo) }} />
      {base !== undefined && <i className="ci-base" style={{ left: at(base) }} />}
      <i className="ci-p" style={{ left: at(ev.p) }} />
    </span>
  )
}

/** The evidence grade as a mark: filled solid, half fair, hollow thin. */
export function GradeMark({ grade }: { grade: Grade }) {
  return (
    <svg className="grade" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <circle cx="6" cy="6" r="5" fill={grade === 'solid' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" />
      {grade === 'fair' && <path d="M6 1a5 5 0 0 1 0 10z" fill="currentColor" />}
    </svg>
  )
}

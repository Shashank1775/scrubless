import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Filters, type Board } from './board/Filters'
import { TendencyList } from './board/TendencyList'
import { tendencies, WINDOWS } from './board/tendencies'
import { loadIndex, loadMap } from './data/load'
import type { Clip, DataIndex, Dataset, GameInfo } from './data/types'
import { inScope } from './lib/stats'
import { mapName, sideRounds } from './lib/format'
import { MapView } from './map/MapView'
import { Reel } from './reel/Reel'
import './app.css'

const PIPELINE = 'cd pipeline && uv run python ingest.py && uv run python export.py'

/** Team id -> games played. */
function gamesPer(games: GameInfo[]): Map<string, number> {
  const n = new Map<string, number>()
  for (const g of games) for (const t of g.teams) n.set(t, (n.get(t) ?? 0) + 1)
  return n
}

const Brand = () => (
  <h1 className="brand">
    <svg viewBox="0 0 28 14" width="28" height="14" aria-hidden="true">
      <rect y="6" width="28" height="2" rx="1" fill="currentColor" opacity=".3" />
      <rect x="17" y="1" width="4" height="12" rx="1" fill="var(--mark)" />
    </svg>
    Scrubless
  </h1>
)

export default function App() {
  const [index, setIndex] = useState<DataIndex>()
  const [data, setData] = useState<Dataset>()
  const [error, setError] = useState('')
  const [board, setBoard] = useState<Board>({ map: '', self: false, team: null, side: 'def', player: null, agent: null, patch: null, win: 'all' })
  const [picked, setPicked] = useState<string | null>() // undefined = follow the top card, null = none
  const [reel, setReel] = useState<{ clips: Clip[]; title: string }>()
  const opener = useRef<HTMLElement>(null) // focus returns here when the reel closes

  useEffect(() => { loadIndex().then(setIndex, (e: Error) => setError(e.message)) }, [])
  const map = board.map || (index?.maps.some((m) => m.map === 'lotus') ? 'lotus' : index?.maps[0]?.map)
  useEffect(() => {
    if (!map) return
    let live = true
    loadMap(map).then((d) => live && setData(d), (e: Error) => live && setError(e.message))
    return () => { live = false }
  }, [map])

  const ready = data?.map === map ? data : undefined
  const teams = useMemo(() => (ready ? [...gamesPer(ready.games)].sort((a, b) => b[1] - a[1]).map(([t]) => t) : []), [ready])
  const featured = useMemo(() => {
    // Featured teams that played this map, most recent first: you scout for the team that plays next.
    const last = (id: string) => ready?.games.reduce((m, g) => (g.teams.includes(id) && g.date > m ? g.date : m), '') ?? ''
    return (index?.featuredTeamIds ?? []).filter(last).sort((a, b) => last(b).localeCompare(last(a)))
  }, [index, ready])
  const self = board.self && featured.length > 0
  // Default opponent: the featured team's most frequent opponent here; ties go to the bigger sample (teams order).
  const vs = gamesPer(ready?.games.filter((g) => g.teams.includes(featured[0])) ?? [])
  const rival = teams.filter((t) => t !== featured[0] && vs.has(t)).sort((a, b) => vs.get(b)! - vs.get(a)!)[0]
  const team = board.team ?? (self ? featured[0] : rival ?? teams[0])
  const win = WINDOWS.find((w) => w.id === board.win) ?? WINDOWS[0]
  const scope = useMemo(
    () => (team ? { team, side: board.side, player: board.player, agent: board.agent, patch: board.patch, tMin: win.tMin, tMax: win.tMax } : undefined),
    [team, board.side, board.player, board.agent, board.patch, win],
  )
  const cards = useMemo(() => (ready && index && scope ? tendencies(ready, scope, index.teams, self) : undefined), [ready, index, scope, self])
  const selected = picked === null ? undefined : cards?.items.find((t) => t.id === picked) ?? cards?.items[0]
  const highlight = useMemo(
    () => (ready && scope && selected ? ready.events.filter((e) => inScope(ready, scope, e) && selected.match(e)) : []),
    [ready, scope, selected],
  )

  if (error) {
    return (
      <main className="app-status" role="alert">
        <Brand />
        <h2>Match data is missing</h2>
        <p>{error}</p>
        <p>Build it from the GRID clone, then reload this page:</p>
        <pre><code>{PIPELINE}</code></pre>
      </main>
    )
  }
  if (!index || !map || !ready) {
    return (
      <main className="app-status" aria-busy="true">
        <Brand />
        <p>{index && map ? `Loading ${mapName(map)}: every round, cast and kill on the map` : 'Loading the match index'}</p>
      </main>
    )
  }

  const judge = index.mode === 'judge'
  const baseline = judge ? 'featured matches' : 'league' // what every baseline is computed over
  const name = team ? index.teams[team] ?? team : ''
  const set = (b: Partial<Board>) => setBoard((old) => ({ ...old, ...b }))
  const play = (clips: Clip[], title: string) => {
    opener.current = document.activeElement as HTMLElement | null
    setReel({ clips, title })
  }
  const close = () => {
    flushSync(() => setReel(undefined)) // unmount the modal first: the page behind it is inert until then
    opener.current?.focus()
  }
  return (
    <div className="app">
      <header className="app-top">
        <Brand />
        {team && <Filters index={index} data={ready} board={{ ...board, map }} team={team} teams={teams} featured={featured} self={self} set={set} />}
      </header>
      <main className="app-main">
        <div className="app-rail">
          {cards && (
            <TendencyList
              heading={self ? 'What opponents will find on us' : `How ${name} ${board.side === 'def' ? 'defend' : 'attack'} ${mapName(map)}`}
              items={cards.items}
              pop={cards.pop}
              side={board.side}
              baseline={baseline}
              empty={`No ${sideRounds(board.side)} for ${name} on ${mapName(map)}. Try the other side or another map.`}
              selected={selected}
              onSelect={setPicked}
              onPlay={play}
            />
          )}
        </div>
        <section className="app-hero" aria-label="Map">
          {scope && <MapView data={ready} scope={scope} baseline={baseline} highlight={highlight} onPlay={play} />}
        </section>
      </main>
      <footer className="app-foot">
        Match data by GRID, used under the hackathon data license. Not endorsed by Riot Games.
        {judge && <span className="excerpt"> Featured excerpt: only {index.featuredTeamIds.map((id) => index.teams[id] ?? id).join(' and ')} matches ship here, so baselines cover those matches, not the whole league.</span>}
      </footer>
      {reel && <Reel data={ready} teams={index.teams} clips={reel.clips} title={reel.title} onClose={close} />}
    </div>
  )
}

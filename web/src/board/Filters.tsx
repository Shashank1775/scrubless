import type { DataIndex, Dataset, Side } from '../data/types'
import { agentName, mapName, SIDE_LABEL } from '../lib/format'
import { WINDOWS, type WindowId } from './tendencies'
import './board.css'

/** Board state as the coach set it. null = default (team) or no filter (player, agent, patch). */
export interface Board { map: string; self: boolean; team: string | null; side: Side; player: string | null; agent: string | null; patch: string | null; win: WindowId }

interface Props {
  index: DataIndex
  data: Dataset
  board: Board // map resolved
  team: string // resolved
  teams: string[] // ids that played this map, most games first
  featured: string[] // featured ids that played this map
  self: boolean
  set: (b: Partial<Board>) => void
}

const SIDES = (['att', 'def'] as const).map((s) => [s, SIDE_LABEL[s]] as const)
const WINDOW_OPTIONS = WINDOWS.map((w) => [w.id, w.label] as const)

export function Filters({ index, data, board, team, teams, featured, self, set }: Props) {
  const roster = new Map<string, string>()
  const agents = new Set<string>()
  const patches = new Set<string>()
  for (const g of data.games) {
    if (!g.teams.includes(team)) continue
    patches.add(g.patch)
    for (const [id, p] of Object.entries(g.players)) if (p.team === team) { roster.set(id, p.name); agents.add(p.agent) }
  }
  const option = (id: string) => <option key={id} value={id}>{index.teams[id] ?? id}</option>
  const fresh = { player: null, agent: null, patch: null }
  return (
    <div className="filters">
      <div className="query">
        <span>{self ? 'Self-scout' : 'Scout'}</span>
        <select aria-label="Team" value={team} onChange={(e) => set({ ...fresh, team: e.target.value })}>
          {featured.length > 0 && <optgroup label="Featured">{featured.map(option)}</optgroup>}
          {!self && <optgroup label="By maps played">{teams.filter((t) => !featured.includes(t)).map(option)}</optgroup>}
        </select>
        <span>on</span>
        <select aria-label="Map" value={board.map} onChange={(e) => set({ ...fresh, map: e.target.value, team: null })}>
          {index.maps.map((m) => <option key={m.map} value={m.map}>{mapName(m.map)}</option>)}
        </select>
        <Segmented name="Side" value={board.side} options={SIDES} onChange={(side) => set({ side })} />
        <label className="switch" title={featured.length ? undefined : 'No featured team played this map'}>
          <input type="checkbox" role="switch" checked={self} disabled={!featured.length} onChange={(e) => set({ ...fresh, self: e.target.checked, team: null })} />
          <span>Self-scout</span>
        </label>
      </div>
      <div className="refine">
        <label className="field">
          <span>Player</span>
          <select value={board.player ?? ''} onChange={(e) => set({ player: e.target.value || null })}>
            <option value="">All players</option>
            {[...roster].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Agent</span>
          <select value={board.agent ?? ''} onChange={(e) => set({ agent: e.target.value || null })}>
            <option value="">All agents</option>
            {[...agents].sort().map((a) => <option key={a} value={a}>{agentName(a)}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Patch</span>
          <select value={board.patch ?? ''} onChange={(e) => set({ patch: e.target.value || null })}>
            <option value="">All patches</option>
            {[...patches].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <div className="field">
          <span aria-hidden="true">Round time</span>
          <Segmented name="Round time" value={board.win} options={WINDOW_OPTIONS} onChange={(win) => set({ win })} />
        </div>
      </div>
    </div>
  )
}

function Segmented<T extends string>({ name, value, options, onChange }: { name: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="seg">
      <legend className="sr-only">{name}</legend>
      {options.map(([v, text]) => (
        <label key={v} data-v={v}>
          <input type="radio" name={name} value={v} checked={v === value} onChange={() => onChange(v)} />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  )
}

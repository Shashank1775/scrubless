// The export contract. Mirrors pipeline/contracts.py: change both together.
// Files under web/public/data/ are gitignored derived GRID data and must never be committed.
//   index.json                        DataIndex
//   maps/<map>/map.json               MapData
//   maps/<map>/events.json            EventTuple[]
//   maps/<map>/tracks/<gameId>.json   GameTracks

export type Side = 'att' | 'def'
export type Kind = 'placeable' | 'smoke' | 'flash' | 'recon' | 'kill' | 'death' | 'first_contact' | 'plant' | 'op_hold'

export interface MapSummary { map: string; games: number; rounds: number }

export interface DataIndex {
  mode: 'full' | 'judge' // judge = featured-team excerpt only; baselines then cover featured matches, not the league
  generatedAt: string
  featuredTeamIds: string[] // Cloud9 / Cloud9 GC when present: self-scout
  teams: Record<string, string> // team id -> name
  maps: MapSummary[]
}

export interface Bounds { minX: number; minY: number; maxX: number; maxY: number } // game cm

export interface Floor {
  cell: number // cm
  minX: number
  minY: number
  nx: number // cells along game x
  ny: number // cells along game y
  v: number[] // occupancy 0..255, v[ix * ny + iy]
}

export interface Callout { name: string; x: number; y: number }

export interface PlayerInfo { name: string; team: string; agent: string }

export interface GameInfo {
  id: string
  seriesId: string
  date: string // YYYY-MM-DD
  event: string
  patch: string
  hz: 1 | 5
  teams: [string, string]
  players: Record<string, PlayerInfo>
}

export interface RoundInfo {
  g: number // index into MapData.games
  n: number // round number, 1-based
  att: string
  def: string
  win: string
  winType: string
  plant: boolean
  op: string[] // player ids holding an Operator at freeze end
  len: number // live seconds
}

export interface MapData {
  map: string
  bounds: Bounds
  floor: Floor
  callouts: Callout[]
  games: GameInfo[]
  rounds: RoundInfo[]
}

// [round index, t, kind, player id, x, y, ability, weapon, op 0/1, area, aimX, aimY]
// t = seconds since the round's freeze end (negative = buy phase).
export type EventTuple = [number, number, Kind, string, number, number, string | null, string | null, 0 | 1, string | null, number | null, number | null]

export interface RoundTrack { t: number[]; p: Record<string, number[]> } // p[player] = [x0, y0, x1, y1, ...] aligned with t
export type GameTracks = Record<string, RoundTrack> // keyed by round number

/** An event decoded once at load, with team/side/agent resolved from the round and game roster. */
export interface GameEvent {
  round: number
  t: number
  kind: Kind
  player: string
  team: string
  side: Side
  agent: string
  x: number
  y: number
  ability: string | null
  weapon: string | null // killer's weapon for kill/death
  op: boolean // kill: with an Operator; death/op_hold: subject held an Operator
  area: string | null // nearest callout
  aim: [number, number] | null // unit 2D aim (casts)
}

export interface Dataset extends MapData { events: GameEvent[] }

/** One reel clip: a round, focused on a moment (seconds since freeze end). */
export interface Clip { round: number; t: number }

/** What a coach can lasso or rank. Each type is a predicate over events: defined here only. */
export const EVENT_TYPES = [
  { id: 'placeable', label: 'Placed utility', test: (e: GameEvent) => e.kind === 'placeable' },
  { id: 'smoke', label: 'Smoke cast', test: (e: GameEvent) => e.kind === 'smoke' },
  { id: 'flash', label: 'Flash cast', test: (e: GameEvent) => e.kind === 'flash' },
  { id: 'recon', label: 'Recon cast', test: (e: GameEvent) => e.kind === 'recon' },
  { id: 'op_hold', label: 'Op position', test: (e: GameEvent) => e.kind === 'op_hold' },
  { id: 'op_kill', label: 'Op kill', test: (e: GameEvent) => e.kind === 'kill' && e.op },
  { id: 'op_death', label: 'Op death', test: (e: GameEvent) => e.kind === 'death' && e.op },
  { id: 'first_contact', label: 'First contact', test: (e: GameEvent) => e.kind === 'first_contact' },
  { id: 'plant', label: 'Plant', test: (e: GameEvent) => e.kind === 'plant' },
  { id: 'kill', label: 'Kill', test: (e: GameEvent) => e.kind === 'kill' },
  { id: 'death', label: 'Death', test: (e: GameEvent) => e.kind === 'death' },
] as const
export type EventTypeId = (typeof EVENT_TYPES)[number]['id']

import type { DataIndex, Dataset, EventTuple, GameEvent, GameTracks, MapData } from './types'

const BASE = `${import.meta.env.BASE_URL}data/`
const cache = new Map<string, Promise<unknown>>()

function memo<T>(key: string, make: () => Promise<T>): Promise<T> {
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key) as Promise<T>
}

async function json<T>(path: string): Promise<T> {
  const r = await fetch(BASE + path)
  if (!r.ok) throw new Error(`Missing data file ${path}. Run the pipeline export first (see README).`)
  return r.json()
}

export const loadIndex = () => memo('index', () => json<DataIndex>('index.json'))

export const loadTracks = (map: string, gameId: string) =>
  memo(`tracks/${gameId}`, () => json<GameTracks>(`maps/${map}/tracks/${gameId}.json`))

export const loadMap = (map: string) =>
  memo(`map/${map}`, async (): Promise<Dataset> => {
    const [data, tuples] = await Promise.all([json<MapData>(`maps/${map}/map.json`), json<EventTuple[]>(`maps/${map}/events.json`)])
    return { ...data, events: tuples.map((e) => decode(data, e)) }
  })

function decode(d: MapData, [round, t, kind, player, x, y, ability, weapon, op, area, aimX, aimY]: EventTuple): GameEvent {
  const r = d.rounds[round]
  const p = d.games[r.g].players[player]
  return {
    round, t, kind, player, team: p.team, side: p.team === r.att ? 'att' : 'def', agent: p.agent,
    x, y, ability, weapon, op: op === 1, area, aim: aimX === null || aimY === null ? null : [aimX, aimY],
  }
}

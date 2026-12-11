import type { Side } from '../data/types'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const SIDE_LABEL: Record<Side, string> = { att: 'Attack', def: 'Defense' }
/** "defense rounds": the population every count on a side is out of. */
export const sideRounds = (s: Side) => `${SIDE_LABEL[s].toLowerCase()} rounds`

/** GRID ids are lowercase ("kay/o", "arc-rose", "lotus"): display names, plain text only. */
export const agentName = (id: string) => (id === 'kay/o' ? 'KAY/O' : cap(id))
export const abilityName = (id: string) => id.split('-').map(cap).join(' ')
export const mapName = cap
export const pct = (p: number) => `${Math.round(p * 100)}%`
export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

const say = (ymd: string, year: boolean) =>
  new Date(`${ymd}T12:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: year ? 'numeric' : undefined, timeZone: 'UTC' })
/** YYYY-MM-DD as "Jul 13, 2026". */
export const date = (ymd: string) => say(ymd, true)
/** A YYYY-MM-DD range in words, the year said once when both ends share it. */
export const dateSpan = (from: string, to: string) =>
  from === to ? date(to) : `${say(from, from.slice(0, 4) !== to.slice(0, 4))} to ${date(to)}`

/** Seconds since freeze end as m:ss (negative = buy phase). */
export function clock(t: number): string {
  const s = Math.round(Math.abs(t))
  return `${t < 0 ? '-' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

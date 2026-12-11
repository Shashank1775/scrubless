import type { Kind, Side } from '../data/types'
import { pct, sideRounds } from '../lib/format'

/** what = ability or Op holder name, where = callout area, p = share of the side's rounds. */
export interface Facts { kind: Kind; what: string; where: string; p: number; side: Side }

type Line = (what: string, where: string, share: string) => string

// [scouting voice, self-scout voice, scouting voice when they attack (else the first)] per card kind.
// Deterministic templates, no generated text.
const LINES: Partial<Record<Kind, [Line, Line, Line?]>> = {
  placeable: [
    (w, a, s) => `Clear ${a} before committing: their ${w} is there in ${s}.`,
    (w, a, s) => `Opponents will find our ${w} at ${a} in ${s}: vary it.`,
    (w, a, s) => `Their ${w} goes down at ${a} in ${s}: read it as their hit and rotate early.`,
  ],
  recon: [
    (w, a, s) => `Expect their ${w} from ${a} in ${s}: break it or show them the wrong site.`,
    (w, a, s) => `Opponents will expect our ${w} from ${a} in ${s}: vary it.`,
    (w, a, s) => `Expect their ${w} from ${a} in ${s}: break it or play off its line.`,
  ],
  smoke: [
    (w, a, s) => `Time your push around their ${w} from ${a}, cast in ${s}.`,
    (w, a, s) => `Opponents can time our ${w} from ${a}, cast in ${s}: vary it.`,
    (w, a, s) => `Their ${w} from ${a}, cast in ${s}, marks the hit: call the rotate on it.`,
  ],
  flash: [
    (w, a, s) => `Turn away from ${a} early: their ${w} comes from there in ${s}.`,
    (w, a, s) => `Opponents will pre-turn our ${w} from ${a}, thrown in ${s}: vary it.`,
  ],
  op_hold: [
    (w, a, s) => `Their Op is up in ${s}, usually ${w} at ${a}: smoke or flash it before you peek.`,
    (w, a, s) => `Opponents will expect our Op in ${s}, usually ${w} at ${a}: vary the setup.`,
  ],
  first_contact: [
    (_, a, s) => `The first fight comes at ${a} in ${s}: have utility ready there.`,
    (_, a, s) => `Opponents will meet us first at ${a} in ${s}: vary the opening.`,
  ],
}

export function antiStrat({ kind, what, where, p, side }: Facts, self: boolean): string {
  const lines = LINES[kind]
  const line = lines && (self ? lines[1] : (side === 'att' && lines[2]) || lines[0])
  return line?.(what, where, `${pct(p)} of ${sideRounds(side)}`) ?? ''
}

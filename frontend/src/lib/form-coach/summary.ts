// Form check summary (lib/form-coach): one set read back from its reps, and the coach's voice.
//
// The summary is what the end screen shows and what the set keeps: how many reps counted and how
// many were clean, the score, the tempo (seconds down, at the bottom, up), the time under tension,
// the range, how even the reps were, and the faults that came up most, the first thing to work on.
//
// The cue gate decides what the coach says out loud and when: one thing at a time, never the same
// word twice within a few seconds, and the rep count when there is nothing to correct.
//
// Pure: summarize() and the gate are tested in summary.test.ts.

import { t, tn } from '../i18n-core.ts'
import type { AnalyzerKind, FaultKey } from './analyzers.ts'
import type { Rep } from './counter.ts'
import { faultText } from './faults.ts'

/** A rep scoring this or more, with no fault, is clean. */
export const CLEAN = 85

export interface Summary {
  kind: AnalyzerKind
  reps: number
  clean: number
  partial: number
  /** Averages over the counted reps, seconds. */
  down: number
  pause: number
  up: number
  /** Seconds a rep takes, start to finish. */
  perRep: number
  /** Time under tension: the counted reps' time, seconds. */
  tut: number
  /** Average range of motion, degrees. */
  rom: number
  /** 0 to 100: how alike the reps' durations were (100 = every rep the same length). */
  consistency: number
  /** 0 to 100, averaged over the counted reps; for a hold, the share of time in good form. */
  score: number
  /** Faults by how many reps (or holds) they came up in, most first. */
  faults: { key: FaultKey; count: number }[]
  /** Holds: seconds in position and in good form. */
  holdSec: number
  goodSec: number
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const r1 = (x: number) => Math.round(x * 10) / 10

export function summarize(kind: AnalyzerKind, reps: readonly Rep[], hold: { holdSec: number; goodSec: number; faults?: FaultKey[] } = { holdSec: 0, goodSec: 0 }): Summary {
  const counted = reps.filter(r => r.counted)
  const tally = new Map<FaultKey, number>()
  for (const r of reps) for (const k of r.faults) tally.set(k, (tally.get(k) ?? 0) + 1)
  for (const k of hold.faults ?? []) tally.set(k, (tally.get(k) ?? 0) + 1)
  const lengths = counted.map(r => (r.t1 - r.t0) / 1000)
  const mean = avg(lengths)
  const sd = Math.sqrt(avg(lengths.map(x => (x - mean) ** 2)))
  const holdScore = hold.holdSec > 0 ? Math.round((hold.goodSec / hold.holdSec) * 100) : 0
  return {
    kind,
    reps: counted.length,
    clean: counted.filter(r => r.score >= CLEAN && !r.faults.length).length,
    partial: reps.length - counted.length,
    down: r1(avg(counted.map(r => r.down))),
    pause: r1(avg(counted.map(r => r.pause))),
    up: r1(avg(counted.map(r => r.up))),
    perRep: r1(mean),
    tut: r1(lengths.reduce((a, b) => a + b, 0)),
    rom: Math.round(avg(counted.map(r => r.rom))),
    consistency: counted.length < 2 || mean <= 0 ? 100 : Math.max(0, Math.round(100 - (sd / mean) * 100)),
    score: kind === 'hold' ? holdScore : Math.round(avg(counted.map(r => r.score))),
    faults: [...tally.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count),
    holdSec: r1(hold.holdSec),
    goodSec: r1(hold.goodSec),
  }
}

/** The line the set keeps as its note: "Form check: 12 reps, 10 clean, score 86/100. Work on: Lift your hips." */
export function noteLine(s: Summary): string {
  const head = s.kind === 'hold'
    ? t('Form check: {0} s held, {1} s in good form.', String(Math.round(s.holdSec)), String(Math.round(s.goodSec)))
    : t('Form check: {0}, {1} clean, score {2}/100.', tn('{0} rep', '{0} reps', s.reps), String(s.clean), String(s.score))
  // The one fault that came up most: the line rides on the set as its note (lib/set-notes.js, 140 characters).
  const top = s.faults.slice(0, 1).map(f => faultText(f.key))
  return top.length ? head + ' ' + t('Work on: {0}.', top.join(', ')) : head
}

/** How the coach talks: nothing twice in a row too soon, one cue at a time. */
export const CUE_GAP_MS = 2500
export const SAME_CUE_MS = 7000

export function createCueGate(gap = CUE_GAP_MS, same = SAME_CUE_MS) {
  let lastAt = -Infinity
  const said = new Map<string, number>()
  return {
    /** The fault to say now, of those holding, or null to stay quiet. */
    pick(faults: readonly FaultKey[], now: number): FaultKey | null {
      if (now - lastAt < gap) return null
      const k = faults.find(f => now - (said.get(f) ?? -Infinity) >= same)
      if (!k) return null
      lastAt = now
      said.set(k, now)
      return k
    },
    /** Whether a rep count can be said now (counts are short and may come more often). */
    count(now: number): boolean {
      if (now - lastAt < 600) return false
      lastAt = now
      return true
    },
  }
}

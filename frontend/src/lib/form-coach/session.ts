// Form check session (lib/form-coach): one set in front of the camera, frame by frame.
//
// It glues the parts together so the screen only draws: the exercise's analyzer reads the pose,
// the counter turns readings into reps or hold time, and the cue gate decides what the coach says
// out loud. Each frame returns what the screen shows and, now and then, one line to speak:
// the rep count, a correction, "Target reached".
//
// Pure: no camera, no clock of its own (the caller passes the time). Tested in session.test.ts.

import { t } from '../i18n-core.ts'
import type { Analyzer, FaultKey, Frame, Reading } from './analyzers.ts'
import { analyzerFor, type CoachSpec } from './catalog.ts'
import { createCounter, type Live, type Rep } from './counter.ts'
import { faultText } from './faults.ts'
import { createCueGate, summarize, type Summary } from './summary.ts'

const NOTHING: Reading = { ok: false, inPosition: false, signal: null, faults: [], deep: [] }

export interface Tick {
  live: Live
  reading: Reading
  /** Something to say now, or null. */
  say: string | null
  /** The last rep finished, kept on screen until the next one. */
  last: Rep | null
}

export interface SessionOpts {
  /** Reps (or seconds, for a hold) the set asks for; 0 for none. */
  target?: number
  /** Seconds between spoken hold times. */
  holdEvery?: number
}

export function createSession(spec: CoachSpec, opts: SessionOpts = {}) {
  const analyzer: Analyzer = analyzerFor(spec)
  return createSessionFor(analyzer, opts)
}

export function createSessionFor(analyzer: Analyzer, opts: SessionOpts = {}) {
  const target = Math.max(0, Math.round(opts.target ?? 0))
  const holdEvery = opts.holdEvery ?? 10
  const counter = createCounter(analyzer)
  const gate = createCueGate()
  const seenFaults = new Set<FaultKey>()
  let last: Rep | null = null
  let saidHold = 0
  let targetSaid = false

  function push(t0: number, frame: Frame | null): Tick {
    const reading = frame ? analyzer.read(frame) : NOTHING
    const live = counter.push(t0, reading)
    for (const k of live.faults) seenFaults.add(k)
    let say: string | null = null
    if (live.done) {
      last = live.done
      if (!live.done.counted) say = faultText(analyzer.shallow)
      else if (target > 0 && live.reps === target && !targetSaid) { targetSaid = true; say = t('Target reached') }
      else if (gate.count(t0)) say = String(live.reps)
    }
    if (analyzer.kind === 'hold' && live.status === 'ready') {
      const sec = Math.floor(live.holdSec)
      if (target > 0 && sec >= target && !targetSaid) { targetSaid = true; saidHold = sec; say = t('Target reached') }
      else if (sec > 0 && sec % holdEvery === 0 && sec !== saidHold) { saidHold = sec; say = String(sec) }
    }
    if (!say && live.status === 'ready') {
      const k = gate.pick(live.faults, t0)
      if (k) say = faultText(k)
    }
    return { live, reading, say, last }
  }

  return {
    analyzer,
    push,
    /** The set so far, read back. */
    summary(): Summary {
      const h = counter.hold()
      return summarize(analyzer.kind, counter.reps(), analyzer.kind === 'hold' ? { ...h, faults: [...seenFaults] } : h)
    },
  }
}

export type Session = ReturnType<typeof createSessionFor>

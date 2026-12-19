// Form check counter (lib/form-coach): reps, their tempo and a score, from the analyzer's signal.
//
// The same machine counts every exercise. The signal is turned into a depth, 0 at rest and 1 at
// full depth (whichever way the angle runs), and a rep is the walk out and back:
//
//   top ──(depth > START)──▶ down ──(depth ≥ BOTTOM)──▶ bottom ──(depth < LEAVE)──▶ up ──(depth ≤ TOP)──▶ top: rep
//
// A rep that turns back before BOTTOM is a partial: not counted, and it says why (too shallow).
// A rep that starts down again before getting back to TOP still counts, flagged as not finished
// (the lockout). Each phase is timed: the lowering, the pause at the bottom, the way up. Faults
// only count once they hold for PERSIST frames in a row, so one jittery frame says nothing.
//
// Holds (a plank) run a clock instead: time in position, and of that the time in good form.
//
// Pure and frame-driven: the camera feeds it, and so do the tests, frame by frame.

import { ema, clamp } from './geometry.ts'
import type { Analyzer, FaultKey, Reading } from './analyzers.ts'

export const START = 0.25
export const BOTTOM = 0.9
export const LEAVE = 0.8
export const TOP = 0.2
/** A turn-back shallower than this is a fidget, not a partial rep worth a word. */
export const PARTIAL_MIN = 0.45
/** Frames a fault has to hold, in a row, before it counts. */
export const PERSIST = 4
/** A rep lost from view for longer than this (ms) is dropped rather than counted late. */
export const LOST_MS = 1500

/** How much each fault takes off a rep's score, out of 100. */
const COST: Partial<Record<FaultKey, number>> = { goLower: 35, armsUp: 35, hipsHigher: 35, pullHigher: 30, lockout: 20, slowDown: 10 }
const DEFAULT_COST = 15

export interface Rep {
  /** 1-based number among the counted reps; 0 for a partial that did not count. */
  n: number
  counted: boolean
  /** Start and end, in ms of the frame clock. */
  t0: number
  t1: number
  /** Seconds lowering, paused at the bottom, coming back up. */
  down: number
  pause: number
  up: number
  /** Range of motion, in degrees of the signal, and the deepest point as a share of full depth. */
  rom: number
  depth: number
  faults: FaultKey[]
  /** 0 to 100. */
  score: number
}

export type Phase = 'top' | 'down' | 'bottom' | 'up'

export interface Live {
  /** No body in view, in view but not in position, or ready (in position and read). */
  status: 'noBody' | 'away' | 'ready'
  phase: Phase
  /** 0 at rest, 1 at full depth; may run a little past either end. */
  depth: number
  reps: number
  /** Faults holding right now (after PERSIST). */
  faults: FaultKey[]
  /** The rep that just finished, on the frame it finished; else null. */
  done: Rep | null
  /** Holds: seconds in position and, of those, in good form. */
  holdSec: number
  goodSec: number
}

export function repScore(faults: readonly FaultKey[]): number {
  return clamp(100 - faults.reduce((n, k) => n + (COST[k] ?? DEFAULT_COST), 0), 0, 100)
}

export function createCounter(a: Analyzer, opts: { persist?: number; alpha?: number } = {}) {
  const persist = opts.persist ?? PERSIST
  const alpha = opts.alpha ?? 0.5
  const span = a.work - a.rest || 1
  let smooth: number | null = null
  let phase: Phase = 'top'
  let reps = 0
  const all: Rep[] = []
  const streak = new Map<FaultKey, number>()
  // The rep being done right now.
  let t0 = 0, tBottom = 0, tLeave = 0, lastTopT = 0, restT = 0, lastSeen = 0, restSig: number | null = null
  let maxDepth = 0, minUpDepth = 1, sigMin = Infinity, sigMax = -Infinity
  let repFaults = new Set<FaultKey>()
  let deepAtMax: FaultKey[] = []
  // Holds.
  let holdMs = 0, goodMs = 0, lastT: number | null = null

  const resetRep = (t: number) => {
    t0 = t; tBottom = 0; tLeave = 0; maxDepth = 0; minUpDepth = 1
    sigMin = Infinity; sigMax = -Infinity; repFaults = new Set(); deepAtMax = []
  }

  const finish = (t: number, extra: FaultKey[]): Rep => {
    const reached = tBottom > 0
    const faults = new Set<FaultKey>(repFaults)
    for (const k of deepAtMax) faults.add(k)
    for (const k of extra) faults.add(k)
    if (!reached) faults.add(a.shallow)
    const down = ((reached ? tBottom : t) - t0) / 1000
    if (reached && a.minDown > 0 && down < a.minDown) faults.add('slowDown')
    const list = [...faults]
    const counted = reached
    if (counted) reps++
    const rep: Rep = {
      n: counted ? reps : 0, counted, t0, t1: t,
      down: Math.max(0, down),
      pause: reached ? Math.max(0, (tLeave || t) - tBottom) / 1000 : 0,
      up: reached ? Math.max(0, t - (tLeave || t)) / 1000 : 0,
      rom: Number.isFinite(sigMax - sigMin) ? sigMax - sigMin : 0,
      depth: maxDepth, faults: list, score: counted ? repScore(list) : 0,
    }
    all.push(rep)
    return rep
  }

  function push(t: number, r: Reading): Live {
    let done: Rep | null = null
    // Faults that hold.
    const now = new Set(r.ok && r.inPosition ? r.faults : [])
    for (const k of [...streak.keys()]) if (!now.has(k)) streak.delete(k)
    for (const k of now) streak.set(k, (streak.get(k) ?? 0) + 1)
    const live = [...streak.entries()].filter(([, n]) => n >= persist).map(([k]) => k)

    if (a.kind === 'hold') {
      const dt = lastT == null ? 0 : Math.min(500, Math.max(0, t - lastT))
      lastT = t
      if (r.ok && r.inPosition) { holdMs += dt; if (!live.length) goodMs += dt }
      return { status: !r.ok ? 'noBody' : r.inPosition ? 'ready' : 'away', phase: 'top', depth: 0, reps: 0, faults: live, done: null, holdSec: holdMs / 1000, goodSec: goodMs / 1000 }
    }

    if (!r.ok || !r.inPosition || r.signal == null) {
      // Lost mid-rep for too long: drop it rather than count a rep nobody saw.
      if (phase !== 'top' && t - lastSeen > LOST_MS) { phase = 'top'; resetRep(t) }
      return { status: r.ok ? 'away' : 'noBody', phase, depth: 0, reps, faults: live, done: null, holdSec: 0, goodSec: 0 }
    }
    lastSeen = t
    smooth = ema(smooth, r.signal, alpha)
    const sig = smooth
    const depth = (sig - a.rest) / span

    if (phase !== 'top') {
      sigMin = Math.min(sigMin, sig); sigMax = Math.max(sigMax, sig)
      for (const k of live) repFaults.add(k)
      if (depth > maxDepth) { maxDepth = depth; deepAtMax = r.deep }
    }

    switch (phase) {
      case 'top':
        // The lowering starts where the body last sat at rest, not where it crossed START.
        if (depth <= START) {
          lastTopT = t
          if (depth <= 0.1) restT = t
          // The range is measured from the rest position the rep started from.
          if (restSig == null || (sig - a.rest) / span < (restSig - a.rest) / span) restSig = sig
        } else {
          resetRep(restT && lastTopT - restT < 1000 ? restT : lastTopT || t)
          phase = 'down'
          const from = restSig ?? sig
          sigMin = Math.min(sig, from); sigMax = Math.max(sig, from); maxDepth = depth; deepAtMax = r.deep
        }
        break
      case 'down':
        if (depth >= BOTTOM) { phase = 'bottom'; tBottom = t; tLeave = t }
        else if (depth <= TOP) {
          // Turned back early: a partial, if it went far enough to mean it.
          if (maxDepth >= PARTIAL_MIN) done = finish(t, [])
          phase = 'top'; lastTopT = t
        }
        break
      case 'bottom':
        // The pause ends on the last frame at full depth, not where the way up crosses LEAVE.
        if (depth >= BOTTOM) tLeave = t
        else if (depth < LEAVE) { phase = 'up'; tLeave = tLeave || t; minUpDepth = depth }
        break
      case 'up':
        if (depth <= TOP) { done = finish(t, []); phase = 'top'; lastTopT = t; restSig = sig }
        else if (depth >= BOTTOM) { phase = 'bottom' }   // a bounce at the bottom, same rep
        else {
          minUpDepth = Math.min(minUpDepth, depth)
          // Started down again without finishing: the rep counts, but it was not locked out.
          if (depth > minUpDepth + 0.3) {
            done = finish(t, a.lockout ? [a.lockout] : [])
            resetRep(t); phase = 'down'; maxDepth = depth; deepAtMax = r.deep
          }
        }
        break
    }
    return { status: 'ready', phase, depth, reps, faults: live, done, holdSec: 0, goodSec: 0 }
  }

  return {
    push,
    reps: () => all.slice(),
    hold: () => ({ holdSec: holdMs / 1000, goodSec: goodMs / 1000 }),
  }
}

export type Counter = ReturnType<typeof createCounter>

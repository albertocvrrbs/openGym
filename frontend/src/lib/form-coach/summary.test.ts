import { describe, it, expect } from 'vitest'
import { createCueGate, noteLine, summarize } from './summary.ts'
import type { Rep } from './counter.ts'

const rep = (n: number, o: Partial<Rep> = {}): Rep => ({
  n, counted: true, t0: n * 3000, t1: n * 3000 + 2500, down: 1.5, pause: 0.2, up: 0.8, rom: 70, depth: 1, faults: [], score: 100, ...o,
})

describe('summarize', () => {
  it('reads a set back: reps, clean reps, tempo, time under tension, faults', () => {
    const s = summarize('reps', [
      rep(1), rep(2), rep(3, { faults: ['hipsSag'], score: 85 }),
      rep(0, { counted: false, n: 0, faults: ['goLower'], score: 0 }),
      rep(4, { faults: ['hipsSag', 'lockout'], score: 65 }),
    ])
    expect(s).toMatchObject({ reps: 4, clean: 2, partial: 1, down: 1.5, pause: 0.2, up: 0.8, perRep: 2.5, tut: 10, rom: 70, consistency: 100 })
    expect(s.score).toBe(Math.round((100 + 100 + 85 + 65) / 4))
    expect(s.faults[0]).toEqual({ key: 'hipsSag', count: 2 })
  })
  it('scores uneven reps as less consistent', () => {
    const s = summarize('reps', [rep(1, { t1: 3000 + 1000 }), rep(2, { t1: 6000 + 4000 })])
    expect(s.consistency).toBeLessThan(60)
  })
  it('scores a hold by its share of good form', () => {
    const s = summarize('hold', [], { holdSec: 40, goodSec: 30, faults: ['hipsSag'] })
    expect(s).toMatchObject({ kind: 'hold', score: 75, holdSec: 40, goodSec: 30 })
  })
  it('writes a short note line for the set', () => {
    const s = summarize('reps', [rep(1), rep(2, { faults: ['hipsSag'], score: 85 })])
    expect(noteLine(s)).toBe('Form check: 2 reps, 1 clean, score 93/100. Work on: Lift your hips.')
    expect(noteLine(summarize('hold', [], { holdSec: 30.4, goodSec: 30.4 }))).toBe('Form check: 30 s held, 30 s in good form.')
  })
})

describe('cue gate', () => {
  it('says one thing at a time and never the same thing too soon', () => {
    const g = createCueGate(2000, 6000)
    expect(g.pick(['hipsSag'], 0)).toBe('hipsSag')
    expect(g.pick(['hipsSag'], 1000)).toBe(null)
    expect(g.pick(['hipsSag'], 3000)).toBe(null)
    expect(g.pick(['hipsSag', 'elbowsFlare'], 3000)).toBe('elbowsFlare')
    expect(g.pick(['hipsSag'], 6500)).toBe('hipsSag')
  })
  it('lets the rep count through between cues', () => {
    const g = createCueGate(2000, 6000)
    expect(g.count(0)).toBe(true)
    expect(g.count(300)).toBe(false)
    expect(g.count(1000)).toBe(true)
  })
})

import { describe, it, expect } from 'vitest'
import { createCounter, repScore } from './counter.ts'
import { plankAnalyzer, pushupAnalyzer, type Reading } from './analyzers.ts'
import { frame, plankPose, pushupPose, sweep } from './poses.test-util.ts'

const NORMAL = { hands: 'normal', base: 'toes', slope: 'flat' } as const

/** Feeds a push-up through the given elbow angles, one frame every `ms`, and returns the counter. */
function run(angles: number[], o: { ms?: number; sag?: number; t0?: number } = {}) {
  const a = pushupAnalyzer(NORMAL)
  const c = createCounter(a, { alpha: 1 })
  const ms = o.ms ?? 50
  let t = o.t0 ?? 0
  const lives = []
  for (const ang of angles) { lives.push(c.push(t, a.read(frame(t, pushupPose(ang, { sag: o.sag }))))); t += ms }
  return { c, lives }
}

describe('rep counter', () => {
  it('counts a full rep, and times its lowering, pause and way up', () => {
    // 160 → 90 in 14 frames (0.7 s), 6 frames at the bottom, back up in 14.
    const angles = [...Array(5).fill(160), ...sweep([160, 90]), ...Array(6).fill(90), ...sweep([90, 160]), ...Array(5).fill(160)]
    const { c, lives } = run(angles)
    const reps = c.reps()
    expect(reps).toHaveLength(1)
    const [r] = reps
    expect(r).toMatchObject({ n: 1, counted: true, faults: [], score: 100 })
    // Timed between the rest and full-depth thresholds, so a little under the 0.7 s each way.
    expect(r!.down).toBeGreaterThan(0.4)
    expect(r!.down).toBeLessThan(0.8)
    expect(r!.pause).toBeGreaterThan(0.2)
    expect(r!.pause).toBeLessThan(0.5)
    expect(r!.up).toBeGreaterThan(0.4)
    expect(r!.up).toBeLessThan(0.8)
    expect(r!.rom).toBeGreaterThan(60)
    expect(lives.filter(l => l.done).length).toBe(1)
    expect(lives.at(-1)!.reps).toBe(1)
  })

  it('counts several reps in a row', () => {
    const one = [...sweep([160, 90]), ...Array(3).fill(90), ...sweep([90, 160]), ...Array(3).fill(160)]
    const { c } = run([...Array(3).fill(160), ...one, ...one, ...one])
    expect(c.reps().filter(r => r.counted)).toHaveLength(3)
    expect(c.reps().map(r => r.n)).toEqual([1, 2, 3])
  })

  it('does not count a rep that turns back halfway, and says to go lower', () => {
    const { c } = run([...Array(3).fill(160), ...sweep([160, 118]), ...sweep([118, 160]), ...Array(3).fill(160)])
    const reps = c.reps()
    expect(reps).toHaveLength(1)
    expect(reps[0]).toMatchObject({ counted: false, n: 0 })
    expect(reps[0]!.faults).toContain('goLower')
  })

  it('ignores a small fidget at the top', () => {
    const { c } = run([...Array(3).fill(160), ...sweep([160, 135]), ...sweep([135, 160]), ...Array(3).fill(160)])
    expect(c.reps()).toHaveLength(0)
  })

  it('counts a rep that never locks out, and flags it', () => {
    const { c } = run([...Array(3).fill(160), ...sweep([160, 90]), ...sweep([90, 125]), ...sweep([125, 90]), ...sweep([90, 160]), ...Array(3).fill(160)])
    const reps = c.reps()
    expect(reps.filter(r => r.counted)).toHaveLength(2)
    expect(reps[0]!.faults).toContain('lockout')
    expect(reps[1]!.faults).not.toContain('lockout')
  })

  it('flags a drop that is too fast', () => {
    const { c } = run([...Array(3).fill(160), 160, 120, 90, ...Array(3).fill(90), ...sweep([90, 160]), 160, 160], { ms: 50 })
    expect(c.reps()[0]!.faults).toContain('slowDown')
  })

  it('counts a fault only once it holds for a few frames', () => {
    const angles = [...Array(5).fill(160), ...sweep([160, 90]), ...Array(4).fill(90), ...sweep([90, 160]), ...Array(3).fill(160)]
    const { c, lives } = run(angles, { sag: 0.15 })
    expect(c.reps()[0]!.faults).toContain('hipsSag')
    expect(c.reps()[0]!.score).toBeLessThan(100)
    expect(lives[1]!.faults).toEqual([])
    expect(lives[6]!.faults).toContain('hipsSag')
  })

  it('drops a rep lost from view for too long', () => {
    const a = pushupAnalyzer(NORMAL)
    const c = createCounter(a, { alpha: 1 })
    let t = 0
    for (const ang of [160, 160, ...sweep([160, 90])]) { c.push(t, a.read(frame(t, pushupPose(ang)))); t += 50 }
    const gone: Reading = { ok: false, inPosition: false, signal: null, faults: [], deep: [] }
    c.push(t + 2000, gone)
    t += 2100
    for (const ang of [...sweep([100, 160]), 160]) { c.push(t, a.read(frame(t, pushupPose(ang)))); t += 50 }
    expect(c.reps().filter(r => r.counted)).toHaveLength(0)
  })

  it('scores a rep from its faults', () => {
    expect(repScore([])).toBe(100)
    expect(repScore(['hipsSag'])).toBe(85)
    expect(repScore(['goLower', 'hipsSag', 'elbowsFlare', 'uneven', 'lockout'])).toBe(0)
  })
})

describe('hold clock', () => {
  it('runs while in position, and counts the good-form part apart', () => {
    const a = plankAnalyzer()
    const c = createCounter(a)
    let t = 0
    for (let i = 0; i < 20; i++) { c.push(t, a.read(frame(t, plankPose(0)))); t += 100 }
    for (let i = 0; i < 20; i++) { c.push(t, a.read(frame(t, plankPose(0.15)))); t += 100 }
    for (let i = 0; i < 10; i++) { c.push(t, a.read(frame(t, plankPose(0, { standing: true })))); t += 100 }
    const h = c.hold()
    expect(h.holdSec).toBeCloseTo(4, 0)
    // The first frames of the sag still count as good until the fault holds.
    expect(h.goodSec).toBeGreaterThan(1.9)
    expect(h.goodSec).toBeLessThan(2.6)
  })
})

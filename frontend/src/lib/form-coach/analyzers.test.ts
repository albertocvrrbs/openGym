import { describe, it, expect } from 'vitest'
import { angle, offLine, rise, tilt } from './geometry.ts'
import { handRatio, plankAnalyzer, pushupAnalyzer, squatAnalyzer, wallSitAnalyzer, crunchAnalyzer, bridgeAnalyzer } from './analyzers.ts'
import { frame, plankPose, pushupPose, squatPose, widths } from './poses.test-util.ts'

const NORMAL = { hands: 'normal', base: 'toes', slope: 'flat' } as const

describe('geometry', () => {
  it('reads a right angle and a straight line', () => {
    expect(angle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90)
    expect(angle({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(180)
  })
  it('reads a point below the line as positive whichever way the line runs', () => {
    expect(offLine({ x: 0, y: 0 }, { x: 5, y: 1 }, { x: 10, y: 0 })).toBeCloseTo(0.1)
    expect(offLine({ x: 10, y: 0 }, { x: 5, y: 1 }, { x: 0, y: 0 })).toBeCloseTo(0.1)
    expect(offLine({ x: 0, y: 0 }, { x: 5, y: -1 }, { x: 10, y: 0 })).toBeCloseTo(-0.1)
  })
  it('tilts and rises in degrees, y growing downwards', () => {
    expect(tilt({ x: 0, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(45)
    expect(rise({ x: 0, y: 1 }, { x: 1, y: 0 })).toBeCloseTo(45)
    expect(rise({ x: 0, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(-45)
  })
})

describe('push-up analyzer', () => {
  const a = pushupAnalyzer(NORMAL)
  it('reads the elbow angle as the signal, in position when lying down', () => {
    const r = a.read(frame(0, pushupPose(90)))
    expect(r.ok).toBe(true)
    expect(r.inPosition).toBe(true)
    expect(r.signal).toBeCloseTo(90, 0)
    expect(r.faults).toEqual([])
  })
  it('sees sagging hips and hips pushed up', () => {
    expect(a.read(frame(0, pushupPose(150, { sag: 0.12 }))).faults).toContain('hipsSag')
    expect(a.read(frame(0, pushupPose(150, { sag: -0.14 }))).faults).toContain('hipsHigh')
    expect(a.read(frame(0, pushupPose(150, { sag: 0.03 }))).faults).toEqual([])
  })
  it('is not in position standing up', () => {
    expect(a.read(frame(0, squatPose(178, 0))).inPosition).toBe(false)
  })
  it('wants the knees down for a kneeling push-up, and straight legs otherwise', () => {
    const knees = pushupAnalyzer({ hands: 'normal', base: 'knees', slope: 'flat' })
    expect(knees.read(frame(0, pushupPose(150, { knees: true }))).faults).toEqual([])
    expect(knees.read(frame(0, pushupPose(150))).faults).toContain('kneesDown')
    expect(a.read(frame(0, pushupPose(150, { knees: true }))).faults).toContain('legsStraight')
  })
  it('checks the hands for a diamond, a close and a wide push-up', () => {
    const img = pushupPose(150)
    const together = widths(img, { sh: 0.4, hands: 0.1 })
    const normal = widths(img, { sh: 0.4, hands: 0.45 })
    const wide = widths(img, { sh: 0.4, hands: 0.75 })
    expect(handRatio(frame(0, img, together))).toBeCloseTo(0.25)
    const diamond = pushupAnalyzer({ hands: 'diamond', base: 'toes', slope: 'flat' })
    expect(diamond.read(frame(0, img, together)).faults).not.toContain('handsTogether')
    expect(diamond.read(frame(0, img, normal)).faults).toContain('handsTogether')
    const close = pushupAnalyzer({ hands: 'close', base: 'toes', slope: 'flat' })
    expect(close.read(frame(0, img, wide)).faults).toContain('handsCloser')
    const w = pushupAnalyzer({ hands: 'wide', base: 'toes', slope: 'flat' })
    expect(w.read(frame(0, img, wide)).faults).not.toContain('handsWider')
    expect(w.read(frame(0, img, normal)).faults).toContain('handsWider')
  })
  it('wants the feet up for a decline and the hands up for an incline', () => {
    const decline = pushupAnalyzer({ hands: 'normal', base: 'toes', slope: 'decline' })
    expect(decline.read(frame(0, pushupPose(150))).faults).toContain('feetHigher')
    expect(decline.read(frame(0, pushupPose(150, { feetUp: 0.45 }))).faults).not.toContain('feetHigher')
    const incline = pushupAnalyzer({ hands: 'normal', base: 'toes', slope: 'incline' })
    expect(incline.read(frame(0, pushupPose(150, { feetUp: 0.1 }))).faults).toContain('handsHigher')
    expect(incline.read(frame(0, pushupPose(150, { feetUp: -0.3 }))).faults).not.toContain('handsHigher')
  })
  it('wants the hips up for a pike push-up', () => {
    const pike = pushupAnalyzer({ hands: 'normal', base: 'toes', slope: 'pike' })
    expect(pike.read(frame(0, pushupPose(150))).faults).toContain('pikeHips')
    expect(pike.read(frame(0, pushupPose(150, { sag: -0.45 }))).faults).not.toContain('pikeHips')
  })
  it('says nothing when the body is out of view', () => {
    const img = pushupPose(90).map(p => ({ ...p, visibility: 0.1 }))
    expect(a.read(frame(0, img)).ok).toBe(false)
  })
})

describe('squat, plank and the other analyzers', () => {
  it('reads the knee angle, and a chest falling forward', () => {
    const s = squatAnalyzer()
    const r = s.read(frame(0, squatPose(100, 30)))
    expect(r.signal).toBeCloseTo(100, 0)
    expect(r.faults).toEqual([])
    expect(s.read(frame(0, squatPose(100, 60))).faults).toContain('chestUp')
  })
  it('wants a wide stance for a sumo squat', () => {
    const s = squatAnalyzer('sumo')
    const img = squatPose(120, 20)
    expect(s.read(frame(0, img, widths(img, { hips: 0.3, feet: 0.35 }))).faults).toContain('stanceWider')
    expect(s.read(frame(0, img, widths(img, { hips: 0.3, feet: 0.7 }))).faults).not.toContain('stanceWider')
  })
  it('holds a plank in a straight line', () => {
    const p = plankAnalyzer()
    expect(p.kind).toBe('hold')
    expect(p.read(frame(0, plankPose(0)))).toMatchObject({ ok: true, inPosition: true, faults: [] })
    expect(p.read(frame(0, plankPose(0.12))).faults).toContain('hipsSag')
    expect(p.read(frame(0, plankPose(0, { standing: true }))).inPosition).toBe(false)
  })
  it('wants the thighs level in a wall sit', () => {
    const w = wallSitAnalyzer()
    expect(w.read(frame(0, squatPose(95, 0))).faults).toEqual([])
    expect(w.read(frame(0, squatPose(125, 0))).faults).toContain('goLower')
  })
  it('runs a bridge and a crunch the other way: the signal goes up with the rep', () => {
    expect(bridgeAnalyzer().work).toBeGreaterThan(bridgeAnalyzer().rest)
    expect(crunchAnalyzer(false).work).toBeGreaterThan(crunchAnalyzer(false).rest)
    expect(crunchAnalyzer(true).work).toBeGreaterThan(crunchAnalyzer(false).work)
  })
})

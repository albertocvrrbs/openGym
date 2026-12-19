import { describe, it, expect } from 'vitest'
import { createSession } from './session.ts'
import { frame, plankPose, pushupPose, sweep } from './poses.test-util.ts'

const PUSHUP = { a: 'pushup', v: { hands: 'normal', base: 'toes', slope: 'flat' } } as const
const one = [...sweep([160, 90]), ...Array(4).fill(90), ...sweep([90, 160]), ...Array(6).fill(160)]

function feed(angles: number[], target = 0, o: { sag?: number } = {}) {
  const s = createSession(PUSHUP, { target })
  const said: string[] = []
  let t = 0
  for (const a of angles) {
    const tick = s.push(t, frame(t, pushupPose(a, { sag: o.sag })))
    if (tick.say) said.push(tick.say)
    t += 50
  }
  return { s, said }
}

describe('form check session', () => {
  it('counts reps out loud and reads the set back', () => {
    const { s, said } = feed([...Array(6).fill(160), ...one, ...one, ...one])
    expect(said).toEqual(['1', '2', '3'])
    const sum = s.summary()
    expect(sum).toMatchObject({ kind: 'reps', reps: 3, clean: 3, partial: 0 })
    expect(sum.score).toBe(100)
  })

  it('says "Target reached" on the rep that reaches the target', () => {
    const { said } = feed([...Array(6).fill(160), ...one, ...one], 2)
    expect(said).toEqual(['1', 'Target reached'])
  })

  it('calls a correction that holds, and not again straight away', () => {
    const { said, s } = feed([...Array(6).fill(160), ...one, ...one, ...one], 0, { sag: 0.15 })
    expect(said.filter(x => x === 'Lift your hips')).toHaveLength(1)
    expect(s.summary().faults[0]?.key).toBe('hipsSag')
  })

  it('stays quiet with nobody in front of the camera', () => {
    const s = createSession(PUSHUP)
    for (let t = 0; t < 3000; t += 50) {
      const tick = s.push(t, null)
      expect(tick.say).toBeNull()
      expect(tick.live.status).toBe('noBody')
    }
    expect(s.summary().reps).toBe(0)
  })

  it('times a hold and says the seconds every ten', () => {
    const s = createSession({ a: 'plank', kind: 'front' }, { target: 25 })
    const said: string[] = []
    for (let t = 0; t <= 26000; t += 100) {
      const tick = s.push(t, frame(t, plankPose(0)))
      if (tick.say) said.push(tick.say)
    }
    expect(said).toEqual(['10', '20', 'Target reached'])
    const sum = s.summary()
    expect(sum.kind).toBe('hold')
    expect(sum.holdSec).toBeGreaterThan(25)
    expect(sum.score).toBeGreaterThan(90)
  })
})

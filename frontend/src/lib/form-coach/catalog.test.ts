import { describe, it, expect } from 'vitest'
import { COACHED, analyzerFor, coachSpecFor, specFromName } from './catalog.ts'
import { EXIDX } from '../exercises.ts'

describe('form check catalogue', () => {
  it('lists only exercises that exist, and only bodyweight ones', () => {
    for (const id of Object.keys(COACHED)) {
      const ex = EXIDX[id]
      expect(ex, id).toBeTruthy()
      expect(ex!.eq, id).toBe('body weight')
    }
  })
  it('coaches holds as holds and the rest as reps', () => {
    for (const [id, spec] of Object.entries(COACHED)) {
      const a = analyzerFor(spec)
      expect(a.kind === 'hold', id).toBe(!!EXIDX[id]!.hd)
    }
  })
  it('knows the push-up variations', () => {
    expect(coachSpecFor(EXIDX['0283'])).toEqual({ a: 'pushup', v: { hands: 'diamond', base: 'toes', slope: 'flat' } })
    expect(coachSpecFor(EXIDX['1311'])).toEqual({ a: 'pushup', v: { hands: 'wide', base: 'toes', slope: 'flat' } })
    expect(coachSpecFor(EXIDX['2921'])).toEqual({ a: 'pushup', v: { hands: 'normal', base: 'toes', slope: 'pike' } })
  })
  it('leaves catalogue exercises off the list alone, whatever their name says', () => {
    expect(coachSpecFor({ id: '1273', n: 'clap push up' })).toBe(null)
  })
  it('matches your own exercises by name, in English or Spanish', () => {
    expect(specFromName('Lagartijas diamante')).toEqual({ a: 'pushup', v: { hands: 'diamond', base: 'toes', slope: 'flat' } })
    expect(specFromName('Flexiones abiertas en rodillas')).toEqual({ a: 'pushup', v: { hands: 'wide', base: 'knees', slope: 'flat' } })
    expect(specFromName('Lagartijas declinadas')).toMatchObject({ v: { slope: 'decline' } })
    expect(specFromName('Sentadilla sumo')).toEqual({ a: 'squat', stance: 'sumo' })
    expect(specFromName('Zancadas')).toEqual({ a: 'lunge' })
    expect(specFromName('Plancha lateral')).toEqual({ a: 'plank', kind: 'side' })
    expect(specFromName('Dominadas abiertas')).toEqual({ a: 'pullup', grip: 'wide' })
    expect(specFromName('Fondos en silla')).toEqual({ a: 'dip' })
    expect(specFromName('Clap push-ups')).toBe(null)
    expect(specFromName('Curl con mancuerna')).toBe(null)
    expect(coachSpecFor({ id: 'c_123', n: 'Jumping jacks', custom: true })).toEqual({ a: 'jack' })
  })
})

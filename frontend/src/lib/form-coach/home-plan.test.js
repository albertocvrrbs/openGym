import { describe, it, expect } from 'vitest'
import { STARTER_PLANS, AWAY_PLANS } from '../../../../api/coach/core/starter-plans.js'
import { COACHED, isHoldSpec } from './catalog.ts'

// The "Home with form check" starter plan promises that the camera coaches every set of it.
describe('home plan with form check', () => {
  const plan = STARTER_PLANS['home-form']
  it('is offered with the plans away from the gym', () => {
    expect(plan).toBeTruthy()
    expect(AWAY_PLANS).toContain('home-form')
  })
  it('has only exercises the camera knows, timed exactly when the camera times them', () => {
    for (const [, , , list] of plan.routines) {
      for (const [id, , , mode] of list) {
        const spec = COACHED[id]
        expect(spec, id).toBeTruthy()
        expect(mode === 'time', id).toBe(isHoldSpec(spec))
      }
    }
  })
})

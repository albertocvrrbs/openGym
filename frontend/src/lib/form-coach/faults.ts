// Form check words (lib/form-coach): what the coach says for each fault, on screen and out loud.
// One short instruction each, the way a coach calls it across the room: what to do, not what went
// wrong. Kept in one place so the live cue, the voice and the summary all read the same.

import { t } from '../i18n-core.ts'
import type { CameraView, FaultKey } from './analyzers.ts'

export function faultText(k: FaultKey): string {
  switch (k) {
    case 'hipsSag': return t('Lift your hips')
    case 'hipsHigh': return t('Lower your hips')
    case 'elbowsFlare': return t('Tuck your elbows in')
    case 'uneven': return t('Keep both sides even')
    case 'legsStraight': return t('Straighten your legs')
    case 'goLower': return t('Go lower')
    case 'lockout': return t('Finish each rep all the way')
    case 'slowDown': return t('Slow down on the way down')
    case 'chestUp': return t('Keep your chest up')
    case 'kneesOut': return t('Push your knees out')
    case 'stepLonger': return t('Take a longer step')
    case 'hipsHigher': return t('Push your hips higher')
    case 'pullHigher': return t('Chin over the bar')
    case 'noSwing': return t('No swinging')
    case 'armsUp': return t('Arms all the way up')
    case 'feetWider': return t('Jump your feet wider')
    case 'handsTogether': return t('Hands together under your chest')
    case 'handsCloser': return t('Bring your hands closer')
    case 'handsWider': return t('Place your hands wider')
    case 'kneesDown': return t('Knees on the floor for this one')
    case 'handsHigher': return t('Hands on something higher')
    case 'feetHigher': return t('Feet up on something higher')
    case 'pikeHips': return t('Hips up, like an upside-down V')
    case 'stanceWider': return t('Take a wider stance')
    case 'bendKnees': return t('Bend your knees, feet flat')
    case 'gripWider': return t('Take a wider grip')
  }
}

/** Where the phone goes, for the line on the start screen. */
export function viewText(v: CameraView): string {
  return v === 'side'
    ? t('Put the phone on the floor to your side, about 2 m away')
    : t('Put the phone in front of you, about 2 m away, whole body in view')
}

// Form check catalogue (lib/form-coach): which exercises the camera coach knows, and how to read
// each one. Catalogue exercises are listed by id, by hand: a push-up with a clap or a twist moves
// differently enough that a name match would coach it wrongly, so only the plain movements and
// their usual variations are in. Your own exercises are matched by name, in English or Spanish
// ("Diamond push-ups", "Lagartijas diamante", "Sentadilla sumo").

import {
  bridgeAnalyzer, crunchAnalyzer, dipAnalyzer, jackAnalyzer, lungeAnalyzer, plankAnalyzer, pullupAnalyzer,
  pushupAnalyzer, squatAnalyzer, wallSitAnalyzer, type Analyzer, type PushupVariant,
} from './analyzers.ts'

export type CoachSpec =
  | { a: 'pushup'; v: PushupVariant }
  | { a: 'squat'; stance: 'normal' | 'sumo' }
  | { a: 'lunge' } | { a: 'bridge' } | { a: 'crunch' } | { a: 'situp' } | { a: 'dip' }
  | { a: 'pullup'; grip: 'normal' | 'wide' }
  | { a: 'jack' }
  | { a: 'plank'; kind: 'front' | 'knees' | 'side' }
  | { a: 'wallSit' }

const P = (hands: PushupVariant['hands'], base: PushupVariant['base'], slope: PushupVariant['slope']): CoachSpec => ({ a: 'pushup', v: { hands, base, slope } })

/** Catalogue id → how to coach it. */
export const COACHED: Readonly<Record<string, CoachSpec>> = {
  // Push-ups and their variations.
  '0662': P('normal', 'toes', 'flat'), '1486': P('normal', 'toes', 'flat'),
  '0283': P('diamond', 'toes', 'flat'), '1174': P('diamond', 'knees', 'flat'), '5866': P('diamond', 'toes', 'decline'),
  '0259': P('close', 'toes', 'flat'), '2398': P('close', 'knees', 'flat'), '0490': P('close', 'toes', 'incline'), '5160': P('close', 'toes', 'incline'),
  '1311': P('wide', 'toes', 'flat'), '3557': P('wide', 'knees', 'flat'), '2740': P('wide', 'wall', 'flat'),
  '3211': P('normal', 'knees', 'flat'), '1182': P('normal', 'knees', 'flat'),
  '0493': P('normal', 'toes', 'incline'), '3785': P('normal', 'toes', 'incline'), '5637': P('normal', 'toes', 'incline'),
  '0279': P('normal', 'toes', 'decline'),
  '2921': P('normal', 'toes', 'pike'), '2831': P('normal', 'toes', 'pike'), '3383': P('normal', 'toes', 'pike'),
  '0659': P('normal', 'wall', 'flat'), '0658': P('normal', 'wall', 'flat'),
  // Squats.
  '1197': { a: 'squat', stance: 'normal' }, '3948': { a: 'squat', stance: 'normal' }, '4714': { a: 'squat', stance: 'normal' },
  '1580': { a: 'squat', stance: 'normal' }, '5630': { a: 'squat', stance: 'normal' }, '1546': { a: 'squat', stance: 'normal' },
  '0514': { a: 'squat', stance: 'normal' }, '0513': { a: 'squat', stance: 'normal' },
  '1064': { a: 'squat', stance: 'sumo' }, '4936': { a: 'squat', stance: 'sumo' }, '4805': { a: 'squat', stance: 'sumo' },
  // Lunges and split squats.
  '0612': { a: 'lunge' }, '1581': { a: 'lunge' }, '3470': { a: 'lunge' }, '1460': { a: 'lunge' }, '0781': { a: 'lunge' }, '4950': { a: 'lunge' },
  // Bridges.
  '2471': { a: 'bridge' }, '0145': { a: 'bridge' }, '0486': { a: 'bridge' }, '3013': { a: 'bridge' },
  // Crunches and sit-ups.
  '0274': { a: 'crunch' }, '0275': { a: 'crunch' }, '4727': { a: 'crunch' }, '3821': { a: 'crunch' }, '3201': { a: 'crunch' },
  '0735': { a: 'situp' }, '0001': { a: 'situp' }, '3202': { a: 'situp' },
  // Dips.
  '0251': { a: 'dip' }, '0814': { a: 'dip' }, '1399': { a: 'dip' }, '4352': { a: 'dip' }, '0129': { a: 'dip' }, '3387': { a: 'dip' }, '3443': { a: 'dip' },
  // Pull-ups and chin-ups.
  '0652': { a: 'pullup', grip: 'normal' }, '1326': { a: 'pullup', grip: 'normal' }, '0253': { a: 'pullup', grip: 'normal' },
  '1327': { a: 'pullup', grip: 'normal' }, '0674': { a: 'pullup', grip: 'normal' }, '1429': { a: 'pullup', grip: 'wide' },
  // Jumping jacks.
  '3094': { a: 'jack' },
  // Holds.
  '0463': { a: 'plank', kind: 'front' }, '5159': { a: 'plank', kind: 'front' }, '3238': { a: 'plank', kind: 'knees' },
  '0715': { a: 'plank', kind: 'side' }, '1470': { a: 'plank', kind: 'side' }, '0133': { a: 'plank', kind: 'side' }, '1469': { a: 'plank', kind: 'side' },
  '7557': { a: 'wallSit' }, '6344': { a: 'wallSit' },
}

/** Lower case, accents off: "Flexión" and "flexion" are the same word here. */
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/**
 * Your own exercise, by its name. Anything the coach would read wrongly (a clap, a jump, one arm,
 * a weight) is left out: those are better without a coach than with a wrong one.
 */
export function specFromName(name: string): CoachSpec | null {
  const n = fold(name)
  if (/clap|plyo|explosiv|archer|one.?arm|single|un brazo|una pierna|handstand|parada de manos|weighted|lastre|con peso|dumbbell|mancuerna|barbell|barra libre|kettlebell|band|liga/.test(n)) return null
  const knees = /knee|rodilla/.test(n)
  if (/push.?up|press.?up|lagartija|flexion|plancha con flexion/.test(n)) {
    const hands = /diamond|diamante|triangul/.test(n) ? 'diamond' : /close|narrow|cerrad|estrech/.test(n) ? 'close' : /wide|abiert|ancha/.test(n) ? 'wide' : 'normal'
    const base = /wall|pared/.test(n) ? 'wall' : knees ? 'knees' : 'toes'
    const slope = /pike|pica|carpa/.test(n) ? 'pike' : /incline|inclinad/.test(n) ? 'incline' : /decline|declinad/.test(n) ? 'decline' : 'flat'
    return P(hands, base, slope)
  }
  if (/wall sit|sentadilla isometrica|silla en la pared|sentadilla en pared|silla isometrica/.test(n)) return { a: 'wallSit' }
  if (/side plank|plancha lateral/.test(n)) return { a: 'plank', kind: 'side' }
  if (/plank|plancha/.test(n)) return { a: 'plank', kind: knees ? 'knees' : 'front' }
  if (/lunge|zancada|desplante|split squat|bulgar/.test(n)) return { a: 'lunge' }
  if (/squat|sentadilla/.test(n)) return { a: 'squat', stance: /sumo|wide|abiert/.test(n) ? 'sumo' : 'normal' }
  if (/glute bridge|hip raise|puente|hip thrust/.test(n)) return { a: 'bridge' }
  if (/sit.?up|abdominal completo|sentadilla abdominal/.test(n)) return { a: 'situp' }
  if (/crunch|abdominal/.test(n)) return { a: 'crunch' }
  if (/\bdips?\b|fondos?\b/.test(n)) return { a: 'dip' }
  if (/pull.?up|chin.?up|dominada/.test(n)) return { a: 'pullup', grip: /wide|abiert|ancha/.test(n) ? 'wide' : 'normal' }
  if (/jumping jack|saltos? de tijera|tijeras?\b/.test(n)) return { a: 'jack' }
  return null
}

/** How to coach an exercise: its catalogue entry, else its name for one of your own; null if not coached. */
export function coachSpecFor(ex: { id?: string; n?: string; custom?: boolean } | null | undefined): CoachSpec | null {
  if (!ex) return null
  const id = String(ex.id ?? '')
  if (COACHED[id]) return COACHED[id]!
  // A catalogue exercise not on the list is not coached: its name may say push-up and mean a clap.
  if (/^\d{4,5}$/.test(id) && !ex.custom) return null
  return ex.n ? specFromName(ex.n) : null
}

/** A hold (timed in seconds) rather than reps. */
export const isHoldSpec = (spec: CoachSpec): boolean => spec.a === 'plank' || spec.a === 'wallSit'

export function analyzerFor(spec: CoachSpec): Analyzer {
  switch (spec.a) {
    case 'pushup': return pushupAnalyzer(spec.v)
    case 'squat': return squatAnalyzer(spec.stance)
    case 'lunge': return lungeAnalyzer()
    case 'bridge': return bridgeAnalyzer()
    case 'crunch': return crunchAnalyzer(false)
    case 'situp': return crunchAnalyzer(true)
    case 'dip': return dipAnalyzer()
    case 'pullup': return pullupAnalyzer(spec.grip)
    case 'jack': return jackAnalyzer()
    case 'plank': return plankAnalyzer(spec.kind)
    case 'wallSit': return wallSitAnalyzer()
  }
}

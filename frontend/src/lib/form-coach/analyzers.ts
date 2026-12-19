// Form check analyzers (lib/form-coach): what the camera coach reads from one frame, per kind of
// exercise. Each analyzer turns a pose into one number that moves with the rep (an elbow angle
// for a push-up, a knee angle for a squat), the faults it sees right now, and whether the pose is
// the variation the workout asked for (hands together for a diamond push-up, on the knees for a
// kneeling one). Counting, timing and scoring the reps from those numbers is the counter's job
// (counter.ts), the same for every exercise.
//
// The thresholds are a coach's rules of thumb, in degrees and in shares of a body length, kept
// lenient: a fault the camera calls wrongly is worse than one it misses, so each one has to hold
// for a few frames (counter.ts) before it is said out loud or counted against the rep.
//
// Pure: frames in, readings out. analyzers.test.ts builds poses by hand and checks each rule.

import { L, LEFT, RIGHT, angle, angle2, clamp, dist, mid, nearSide, offLine, rise, seen, tilt, vis, type Pt, type Side } from './geometry.ts'

/** Everything the coach can say about form. The words are in faults.ts. */
export type FaultKey =
  | 'hipsSag' | 'hipsHigh' | 'elbowsFlare' | 'uneven' | 'legsStraight'
  | 'goLower' | 'lockout' | 'slowDown' | 'chestUp' | 'kneesOut' | 'stepLonger'
  | 'hipsHigher' | 'pullHigher' | 'noSwing' | 'armsUp' | 'feetWider'
  | 'handsTogether' | 'handsCloser' | 'handsWider' | 'kneesDown' | 'handsHigher' | 'feetHigher'
  | 'pikeHips' | 'stanceWider' | 'bendKnees' | 'gripWider'

/** One camera frame: the time in ms, the picture's landmarks (same unit across and down), the 3D guess. */
export interface Frame { t: number; img: Pt[]; world: Pt[] | null }

export interface Reading {
  /** The body parts this exercise needs are in view. */
  ok: boolean
  /** In the position the exercise is done in (lying for a push-up, standing for a squat). */
  inPosition: boolean
  /** The angle that moves with the rep, in degrees; null when there is none to read. */
  signal: number | null
  /** Form faults seen in this frame. */
  faults: FaultKey[]
  /** Faults that only count if they still hold at the bottom of the rep (the chin under the bar). */
  deep: FaultKey[]
}

export type AnalyzerKind = 'reps' | 'hold'
export type CameraView = 'side' | 'front'

export interface Analyzer {
  /** Which family this is, for the words on screen (faults.ts analyzerLabel). */
  family: Family
  kind: AnalyzerKind
  /** Where the phone goes for the best read. */
  view: CameraView
  /** The signal at rest and at full depth. Either way round: a bridge's signal goes up. */
  rest: number
  work: number
  /** Said when a rep turns back before full depth, and when it stops short of the finish. */
  shallow: FaultKey
  lockout: FaultKey | null
  /** A lowering faster than this, in seconds, is a drop rather than a rep. 0 turns it off. */
  minDown: number
  read(f: Frame): Reading
}

export type Family = 'pushup' | 'squat' | 'lunge' | 'bridge' | 'crunch' | 'situp' | 'dip' | 'pullup' | 'jack' | 'plank' | 'sidePlank' | 'wallSit'

/** A push-up, as three independent choices: where the hands go, what the body rests on, the slope. */
export interface PushupVariant {
  hands: 'normal' | 'diamond' | 'close' | 'wide'
  base: 'toes' | 'knees' | 'wall'
  slope: 'flat' | 'incline' | 'decline' | 'pike'
}

const NONE: Reading = { ok: false, inPosition: false, signal: null, faults: [], deep: [] }

/** A joint angle, in 3D from the world landmarks when they are there, else in the picture. */
function joint(f: Frame, a: number, b: number, c: number): number {
  const w = f.world
  if (w && w[a] && w[b] && w[c]) return angle(w[a], w[b], w[c])
  return angle2(f.img[a]!, f.img[b]!, f.img[c]!)
}

/** The same joint on both sides, averaged over the sides seen well; null if neither is. */
function bothSides(f: Frame, pick: (s: Side) => [number, number, number], min = 0.5): { avg: number; l: number | null; r: number | null } | null {
  const one = (s: Side) => { const [a, b, c] = pick(s); return seen(f.img, [a, b, c], min) ? joint(f, a, b, c) : null }
  const l = one(LEFT), r = one(RIGHT)
  if (l == null && r == null) return null
  return { avg: l != null && r != null ? (l + r) / 2 : (l ?? r)!, l, r }
}

/** A width in metres from the world landmarks, or in the picture as a fallback. */
function width(f: Frame, a: number, b: number): number {
  const w = f.world
  return w && w[a] && w[b] ? dist(w[a], w[b]) : dist(f.img[a]!, f.img[b]!)
}

/** Hands' width against shoulders' width: about 1 for a normal push-up, under 0.6 for a diamond. */
export function handRatio(f: Frame): number | null {
  if (!seen(f.img, [L.LWR, L.RWR, L.LSH, L.RSH], 0.3)) return null
  const sh = width(f, L.LSH, L.RSH)
  return sh > 0 ? width(f, L.LWR, L.RWR) / sh : null
}

/** Feet's width against hips' width: about 1 to 1.5 standing normally, 2 or more in a sumo stance. */
export function stanceRatio(f: Frame): number | null {
  if (!seen(f.img, [L.LAN, L.RAN, L.LHIP, L.RHIP], 0.3)) return null
  const hip = width(f, L.LHIP, L.RHIP)
  return hip > 0 ? width(f, L.LAN, L.RAN) / hip : null
}

/**
 * How far the upper arm points away from the body, seen from above (degrees): about 30 to 45 with
 * the elbows tucked at the bottom of a push-up, 80 or more when they flare out to the sides.
 * Needs the 3D guess; null without it.
 */
export function elbowFlare(f: Frame, s: Side): number | null {
  const w = f.world
  if (!w) return null
  const sh = w[s.sh], el = w[s.el], hip = w[s.hip]
  if (!sh || !el || !hip) return null
  // Top-down: x across, z in depth; y (up and down) is dropped.
  return angle({ x: el.x, y: el.z ?? 0 }, { x: sh.x, y: sh.z ?? 0 }, { x: hip.x, y: hip.z ?? 0 })
}

/** Whether the shoulders face the camera (front view) rather than show one side. */
export function facesCamera(img: readonly Pt[]): boolean {
  const sh = mid(img[L.LSH]!, img[L.RSH]!), hip = mid(img[L.LHIP]!, img[L.RHIP]!)
  const torso = Math.hypot(sh.x - hip.x, sh.y - hip.y)
  return torso > 0 && Math.abs(img[L.LSH]!.x - img[L.RSH]!.x) / torso > 0.45
}

function push(out: FaultKey[], on: boolean, k: FaultKey) { if (on) out.push(k) }

// ---- Push-ups ---------------------------------------------------------------------------------

export function pushupAnalyzer(v: PushupVariant): Analyzer {
  const work = v.slope === 'pike' || v.base === 'wall' ? 100 : v.hands === 'normal' ? 90 : 95
  return {
    family: 'pushup', kind: 'reps', view: 'side', rest: 160, work, shallow: 'goLower', lockout: 'lockout', minDown: 0.4,
    read(f) {
      const s = nearSide(f.img)
      const end = v.base === 'knees' ? s.kn : s.an
      if (!seen(f.img, [s.sh, s.el, s.wr, s.hip, end], 0.5)) return NONE
      const img = f.img
      const sh = img[s.sh]!, hip = img[s.hip]!, foot = img[end]!
      const body = tilt(sh, foot)
      // Lying down for the floor ones, leaning for the wall: a push-up is never done standing.
      const inPosition = v.base === 'wall' ? body > 45 && body < 85 : body < (v.slope === 'incline' ? 60 : v.slope === 'pike' ? 70 : 45)
      const elbows = bothSides(f, x => [x.sh, x.el, x.wr])
      if (!elbows) return NONE
      const faults: FaultKey[] = []
      const line = offLine(sh, hip, foot)
      if (v.slope === 'pike') {
        // The hips are the top of an upside-down V: a body that flattens out is a normal push-up.
        const hipAngle = angle2(sh, hip, img[s.an] ?? foot)
        push(faults, hipAngle > 140, 'pikeHips')
      } else {
        push(faults, line > 0.07, 'hipsSag')
        push(faults, line < -0.09, 'hipsHigh')
      }
      // Elbows: only read in the lower half of the rep, where a flare shows and matters.
      if (v.hands !== 'wide' && v.slope !== 'pike' && elbows.avg < 130) {
        const fl = elbowFlare(f, s)
        push(faults, fl != null && fl > (v.hands === 'normal' ? 75 : 60), 'elbowsFlare')
      }
      push(faults, elbows.l != null && elbows.r != null && Math.abs(elbows.l - elbows.r) > 25, 'uneven')
      // What the body rests on: shins on the floor bend the knees, toes keep the legs long.
      if (seen(img, [s.hip, s.kn, s.an], 0.5)) {
        const knee = joint(f, s.hip, s.kn, s.an)
        // On the knees the thigh rises with the body, about 150°; on the toes the leg is straight.
        if (v.base === 'knees') push(faults, knee > 168, 'kneesDown')
        else if (v.base === 'toes') push(faults, knee < 158, 'legsStraight')
      }
      // Where the hands go.
      const hr = handRatio(f)
      if (hr != null) {
        if (v.hands === 'diamond') push(faults, hr > 0.85, 'handsTogether')
        else if (v.hands === 'close') push(faults, hr > 1.25, 'handsCloser')
        else if (v.hands === 'wide') push(faults, hr < 1.3, 'handsWider')
      }
      // The slope: hands above the feet for an incline, feet above the hands for a decline.
      if (v.base === 'toes' && seen(img, [s.an], 0.5)) {
        const up = rise(img[s.an]!, img[s.wr]!)
        if (v.slope === 'incline') push(faults, up < 6, 'handsHigher')
        else if (v.slope === 'decline') push(faults, up > -6, 'feetHigher')
      }
      return { ok: true, inPosition, signal: elbows.avg, faults, deep: [] }
    },
  }
}

// ---- Squats and lunges ------------------------------------------------------------------------

export function squatAnalyzer(stance: 'normal' | 'sumo' = 'normal'): Analyzer {
  return {
    family: 'squat', kind: 'reps', view: 'side', rest: 165, work: stance === 'sumo' ? 105 : 100, shallow: 'goLower', lockout: null, minDown: 0.4,
    read(f) {
      const s = nearSide(f.img, ['sh', 'hip', 'kn', 'an'])
      if (!seen(f.img, [s.sh, s.hip, s.kn, s.an], 0.5)) return NONE
      const knees = bothSides(f, x => [x.hip, x.kn, x.an])
      if (!knees) return NONE
      const img = f.img
      const torso = tilt(img[s.hip]!, img[s.sh]!)
      const faults: FaultKey[] = []
      const deep: FaultKey[] = []
      // The chest falling forward: more than 50° off upright (40° in a sumo, which stays taller).
      push(faults, knees.avg < 140 && 90 - torso > (stance === 'sumo' ? 40 : 50), 'chestUp')
      // Knees caving in, which only a front view shows: knees closer together than the feet.
      if (facesCamera(img) && knees.avg < 140) {
        const kw = width(f, L.LKN, L.RKN), aw = width(f, L.LAN, L.RAN)
        push(deep, aw > 0 && kw < aw * 0.8, 'kneesOut')
      }
      if (stance === 'sumo') {
        const r = stanceRatio(f)
        push(faults, r != null && r < 1.5, 'stanceWider')
      }
      return { ok: true, inPosition: torso > 30, signal: knees.avg, faults, deep }
    },
  }
}

export function lungeAnalyzer(): Analyzer {
  return {
    family: 'lunge', kind: 'reps', view: 'side', rest: 165, work: 100, shallow: 'goLower', lockout: null, minDown: 0.4,
    read(f) {
      const s = nearSide(f.img, ['sh', 'hip', 'kn', 'an'])
      if (!seen(f.img, [s.sh, s.hip, s.kn, s.an], 0.5)) return NONE
      const knees = bothSides(f, x => [x.hip, x.kn, x.an], 0.3)
      if (!knees) return NONE
      // The front knee bends the most: the rep follows it, whichever leg leads this time.
      const signal = Math.min(knees.l ?? 180, knees.r ?? 180)
      const img = f.img
      const torso = tilt(img[s.hip]!, img[s.sh]!)
      const faults: FaultKey[] = []
      push(faults, signal < 140 && 90 - torso > 25, 'chestUp')
      // A step too short: the feet end up under the hips and the front knee shoots forward.
      if (signal < 125 && seen(img, [L.LAN, L.RAN, s.hip], 0.3)) {
        const leg = Math.max(1e-6, width(f, s.hip, s.kn) + width(f, s.kn, s.an))
        push(faults, width(f, L.LAN, L.RAN) / leg < 0.55, 'stepLonger')
      }
      return { ok: true, inPosition: torso > 40, signal, faults, deep: [] }
    },
  }
}

// ---- Floor work: bridges, crunches, sit-ups ---------------------------------------------------

export function bridgeAnalyzer(): Analyzer {
  return {
    family: 'bridge', kind: 'reps', view: 'side', rest: 135, work: 168, shallow: 'hipsHigher', lockout: null, minDown: 0,
    read(f) {
      const s = nearSide(f.img, ['sh', 'hip', 'kn', 'an'])
      if (!seen(f.img, [s.sh, s.hip, s.kn], 0.5)) return NONE
      const img = f.img
      const signal = joint(f, s.sh, s.hip, s.kn)
      const faults: FaultKey[] = []
      if (seen(img, [s.an], 0.5)) push(faults, joint(f, s.hip, s.kn, s.an) > 135, 'bendKnees')
      return { ok: true, inPosition: tilt(img[s.sh]!, img[s.kn]!) < 45, signal, faults, deep: [] }
    },
  }
}

/** A crunch lifts the shoulders a little; a sit-up brings the chest up to the knees. */
export function crunchAnalyzer(full: boolean): Analyzer {
  return {
    family: full ? 'situp' : 'crunch', kind: 'reps', view: 'side', rest: 8, work: full ? 60 : 26, shallow: full ? 'goLower' : 'goLower', lockout: null, minDown: 0.3,
    read(f) {
      const s = nearSide(f.img, ['sh', 'hip', 'kn'])
      if (!seen(f.img, [s.sh, s.hip, s.kn], 0.5)) return NONE
      const img = f.img
      // How far the back has come off the floor, in the picture: a side view shows it plainly.
      const lift = clamp(tilt(img[s.hip]!, img[s.sh]!), 0, 90)
      const shoulderUp = img[s.sh]!.y < img[s.hip]!.y
      const signal = shoulderUp ? lift : 0
      const lying = tilt(img[s.hip]!, img[s.kn]!) < 70
      return { ok: true, inPosition: lying, signal, faults: [], deep: [] }
    },
  }
}

// ---- Bars and benches: dips, pull-ups ---------------------------------------------------------

export function dipAnalyzer(): Analyzer {
  return {
    family: 'dip', kind: 'reps', view: 'side', rest: 160, work: 95, shallow: 'goLower', lockout: 'lockout', minDown: 0.4,
    read(f) {
      const s = nearSide(f.img, ['sh', 'el', 'wr', 'hip'])
      if (!seen(f.img, [s.sh, s.el, s.wr, s.hip], 0.5)) return NONE
      const elbows = bothSides(f, x => [x.sh, x.el, x.wr])
      if (!elbows) return NONE
      const img = f.img
      const faults: FaultKey[] = []
      push(faults, elbows.l != null && elbows.r != null && Math.abs(elbows.l - elbows.r) > 25, 'uneven')
      return { ok: true, inPosition: tilt(img[s.hip]!, img[s.sh]!) > 40, signal: elbows.avg, faults, deep: [] }
    },
  }
}

export function pullupAnalyzer(grip: 'normal' | 'wide' = 'normal'): Analyzer {
  return {
    family: 'pullup', kind: 'reps', view: 'front', rest: 150, work: 80, shallow: 'pullHigher', lockout: 'lockout', minDown: 0.4,
    read(f) {
      const img = f.img
      if (!seen(img, [L.NOSE, L.LSH, L.RSH, L.LEL, L.REL, L.LWR, L.RWR], 0.4)) return NONE
      const elbows = bothSides(f, x => [x.sh, x.el, x.wr], 0.4)
      if (!elbows) return NONE
      const faults: FaultKey[] = []
      const deep: FaultKey[] = []
      const wrists = mid(img[L.LWR]!, img[L.RWR]!), sh = mid(img[L.LSH]!, img[L.RSH]!)
      // Chin over the bar: at the top the nose has to come up to the hands.
      push(deep, img[L.NOSE]!.y > wrists.y, 'pullHigher')
      // Swinging: the body tilting away from upright under the bar.
      if (seen(img, [L.LHIP, L.RHIP], 0.4)) {
        const hip = mid(img[L.LHIP]!, img[L.RHIP]!)
        push(faults, 90 - tilt(hip, sh) > 25, 'noSwing')
      }
      push(faults, elbows.l != null && elbows.r != null && Math.abs(elbows.l - elbows.r) > 30, 'uneven')
      if (grip === 'wide') {
        const hr = handRatio(f)
        push(faults, hr != null && hr < 1.4, 'gripWider')
      }
      return { ok: true, inPosition: wrists.y < sh.y, signal: elbows.avg, faults, deep }
    },
  }
}

// ---- Jumping jacks ----------------------------------------------------------------------------

export function jackAnalyzer(): Analyzer {
  return {
    family: 'jack', kind: 'reps', view: 'front', rest: 30, work: 145, shallow: 'armsUp', lockout: null, minDown: 0,
    read(f) {
      const img = f.img
      if (!seen(img, [L.LSH, L.RSH, L.LWR, L.RWR, L.LHIP, L.RHIP], 0.4)) return NONE
      // The arms' sweep out to the sides, in the picture: the camera faces the body.
      const arms = (angle2(img[L.LHIP]!, img[L.LSH]!, img[L.LWR]!) + angle2(img[L.RHIP]!, img[L.RSH]!, img[L.RWR]!)) / 2
      const deep: FaultKey[] = []
      const r = stanceRatio(f)
      push(deep, r != null && r < 1.6, 'feetWider')
      const torso = tilt(mid(img[L.LHIP]!, img[L.RHIP]!), mid(img[L.LSH]!, img[L.RSH]!))
      return { ok: true, inPosition: torso > 60, signal: arms, faults: [], deep }
    },
  }
}

// ---- Holds ------------------------------------------------------------------------------------

/** A plank on the forearms or the hands, on the toes or the knees, or on one side. */
export function plankAnalyzer(kind: 'front' | 'knees' | 'side' = 'front'): Analyzer {
  return {
    family: kind === 'side' ? 'sidePlank' : 'plank', kind: 'hold', view: kind === 'side' ? 'front' : 'side',
    rest: 0, work: 0, shallow: 'goLower', lockout: null, minDown: 0,
    read(f) {
      const img = f.img
      const s = nearSide(img, ['sh', 'hip', 'kn', 'an'])
      const end = kind === 'knees' ? s.kn : s.an
      if (!seen(img, [s.sh, s.hip, end], 0.5)) return NONE
      const sh = img[s.sh]!, hip = img[s.hip]!, foot = img[end]!
      const faults: FaultKey[] = []
      const line = offLine(sh, hip, foot)
      push(faults, line > 0.07, 'hipsSag')
      push(faults, line < -0.09, 'hipsHigh')
      if (kind !== 'knees' && seen(img, [s.kn, s.an], 0.5)) push(faults, joint(f, s.hip, s.kn, s.an) < 145, 'legsStraight')
      return { ok: true, inPosition: tilt(sh, foot) < 40, signal: null, faults, deep: [] }
    },
  }
}

/** A wall sit or a held squat: thighs about level, knees near a right angle. */
export function wallSitAnalyzer(): Analyzer {
  return {
    family: 'wallSit', kind: 'hold', view: 'side', rest: 0, work: 0, shallow: 'goLower', lockout: null, minDown: 0,
    read(f) {
      const s = nearSide(f.img, ['sh', 'hip', 'kn', 'an'])
      if (!seen(f.img, [s.sh, s.hip, s.kn, s.an], 0.5)) return NONE
      const knee = joint(f, s.hip, s.kn, s.an)
      const faults: FaultKey[] = []
      push(faults, knee > 115, 'goLower')
      return { ok: true, inPosition: knee < 140, signal: null, faults, deep: [] }
    },
  }
}

/** Visibility of a point, re-exported for the overlay (which dims what the model barely sees). */
export { vis }

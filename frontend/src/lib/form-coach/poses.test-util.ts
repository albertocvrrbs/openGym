// Hand-built poses for the form check tests: a body drawn from a few joint angles, so a test reads
// "a push-up at 90° with the hips 10% low" instead of 33 coordinates.

import { L, type Pt } from './geometry.ts'
import type { Frame } from './analyzers.ts'

const blank = (): Pt[] => Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }))
const set = (pts: Pt[], i: number, p: Pt) => { pts[i] = { visibility: 1, ...p } }
const RAD = Math.PI / 180

/** Both sides at the same place: a side view, where one side hides the other. */
function mirror(pts: Pt[], pairs: [number, number][]) { for (const [a, b] of pairs) pts[b] = { ...pts[a]! } }
const PAIRS: [number, number][] = [[L.LSH, L.RSH], [L.LEL, L.REL], [L.LWR, L.RWR], [L.LHIP, L.RHIP], [L.LKN, L.RKN], [L.LAN, L.RAN], [L.LEAR, L.REAR]]

/**
 * A push-up seen from the side, facing right: the elbow bent to `elbow` degrees, the hips `sag`
 * (a share of the body length, + low, − high), the feet `feetUp` higher than the hands (for a
 * decline), on the knees if `knees`.
 */
export function pushupPose(elbow: number, o: { sag?: number; knees?: boolean; feetUp?: number } = {}): Pt[] {
  const pts = blank()
  const arm = 0.15
  const wr = { x: 0.9, y: 0.8 }
  const reach = 2 * arm * Math.sin((elbow / 2) * RAD)
  const sh = { x: wr.x, y: wr.y - reach }
  const el = { x: wr.x - arm * Math.cos((elbow / 2) * RAD), y: wr.y - reach / 2 }
  const an = { x: 0.1, y: 0.8 - (o.feetUp ?? 0) }
  const end = o.knees ? { x: 0.35, y: 0.8 } : an
  const len = Math.hypot(sh.x - end.x, sh.y - end.y)
  const hip = { x: (sh.x + end.x) / 2, y: (sh.y + end.y) / 2 + (o.sag ?? 0) * len }
  // A straight leg: the knee on the line from hip to ankle (or on the floor, for the knees).
  const knee = o.knees ? { x: 0.35, y: 0.8 } : { x: (hip.x + an.x) / 2, y: (hip.y + an.y) / 2 }
  const shin = o.knees ? { x: 0.05, y: 0.8 } : an
  set(pts, L.LSH, sh); set(pts, L.LEL, el); set(pts, L.LWR, wr)
  set(pts, L.LHIP, hip); set(pts, L.LKN, knee); set(pts, L.LAN, shin)
  set(pts, L.LEAR, { x: sh.x + 0.06, y: sh.y - 0.02 }); set(pts, L.NOSE, { x: sh.x + 0.09, y: sh.y })
  mirror(pts, PAIRS)
  return pts
}

/** A squat seen from the side, facing right: the knee bent to `knee` degrees, the torso leaning `lean` degrees off upright. */
export function squatPose(knee: number, lean = 20): Pt[] {
  const pts = blank()
  const shin = 0.22, thigh = 0.22, torso = 0.3
  const an = { x: 0.5, y: 0.9 }
  // Shin leans forward by half the knee's bend from straight, the thigh back by the other half.
  const bend = 180 - knee
  const kn = { x: an.x + shin * Math.sin((bend / 2) * RAD), y: an.y - shin * Math.cos((bend / 2) * RAD) }
  const hip = { x: kn.x - thigh * Math.sin((bend / 2) * RAD), y: kn.y - thigh * Math.cos((bend / 2) * RAD) }
  const sh = { x: hip.x + torso * Math.sin(lean * RAD), y: hip.y - torso * Math.cos(lean * RAD) }
  set(pts, L.LAN, an); set(pts, L.LKN, kn); set(pts, L.LHIP, hip); set(pts, L.LSH, sh)
  set(pts, L.LEL, { x: sh.x + 0.1, y: sh.y + 0.05 }); set(pts, L.LWR, { x: sh.x + 0.2, y: sh.y + 0.05 })
  set(pts, L.LEAR, { x: sh.x + 0.03, y: sh.y - 0.08 }); set(pts, L.NOSE, { x: sh.x + 0.06, y: sh.y - 0.08 })
  mirror(pts, PAIRS)
  return pts
}

/** A forearm plank seen from the side: hips `sag` off the line, + low. */
export function plankPose(sag = 0, o: { standing?: boolean } = {}): Pt[] {
  if (o.standing) return squatPose(178, 0)
  const pts = blank()
  const sh = { x: 0.8, y: 0.62 }, an = { x: 0.1, y: 0.78 }
  const len = Math.hypot(sh.x - an.x, sh.y - an.y)
  const hip = { x: (sh.x + an.x) / 2, y: (sh.y + an.y) / 2 + sag * len }
  set(pts, L.LSH, sh); set(pts, L.LEL, { x: 0.8, y: 0.8 }); set(pts, L.LWR, { x: 0.95, y: 0.8 })
  set(pts, L.LHIP, hip); set(pts, L.LKN, { x: (hip.x + an.x) / 2, y: (hip.y + an.y) / 2 }); set(pts, L.LAN, an)
  set(pts, L.LEAR, { x: 0.86, y: 0.6 }); set(pts, L.NOSE, { x: 0.9, y: 0.62 })
  mirror(pts, PAIRS)
  return pts
}

/** World landmarks with real widths: shoulders `sh` apart, hands `hands` apart, feet `feet` apart (metres). */
export function widths(img: Pt[], o: { sh?: number; hands?: number; hips?: number; feet?: number }): Pt[] {
  const w = img.map(p => ({ ...p, z: 0 }))
  const spread = (a: number, b: number, d: number | undefined) => {
    if (d == null) return
    w[a] = { ...w[a]!, z: -d / 2 }
    w[b] = { ...w[b]!, z: d / 2 }
  }
  spread(L.LSH, L.RSH, o.sh)
  spread(L.LWR, L.RWR, o.hands)
  spread(L.LHIP, L.RHIP, o.hips)
  spread(L.LAN, L.RAN, o.feet)
  return w
}

export const frame = (t: number, img: Pt[], world: Pt[] | null = null): Frame => ({ t, img, world })

/** A smooth walk of the signal through the given angles, `ms` apart per degree step. */
export function sweep(points: number[], step = 5): number[] {
  const out: number[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!, b = points[i + 1]!
    const n = Math.max(1, Math.round(Math.abs(b - a) / step))
    for (let k = 0; k < n; k++) out.push(a + ((b - a) * k) / n)
  }
  out.push(points[points.length - 1]!)
  return out
}

// Form check geometry (lib/form-coach): the few measurements the camera coach takes from a pose.
//
// A pose is the 33 body landmarks of MediaPipe's pose model. Two copies arrive per frame: the
// image landmarks (x, y across the picture, here already scaled so one unit is the same length
// across and down) and the world landmarks (metres, centred on the hips, a real 3D guess). Angles
// at a joint are read in 3D from the world copy when it is there, since a bent elbow seen from the
// front looks straight in the picture; lines that must be straight (a plank, a push-up) are read
// in the picture, where a side view shows a sagging hip exactly as a coach sees it.
//
// Pure: no camera, no DOM. The analyzers (analyzers.ts) and their tests call these.

export interface Pt { x: number; y: number; z?: number; visibility?: number }

/** The landmark indices the coach reads (MediaPipe pose, 33 points). */
export const L = {
  NOSE: 0, LEAR: 7, REAR: 8,
  LSH: 11, RSH: 12, LEL: 13, REL: 14, LWR: 15, RWR: 16,
  LHIP: 23, RHIP: 24, LKN: 25, RKN: 26, LAN: 27, RAN: 28,
} as const

/** One side's joints, by name, so an analyzer reads "shoulder, elbow, wrist" for either side. */
export interface Side { sh: number; el: number; wr: number; hip: number; kn: number; an: number; ear: number }
export const LEFT: Side = { sh: L.LSH, el: L.LEL, wr: L.LWR, hip: L.LHIP, kn: L.LKN, an: L.LAN, ear: L.LEAR }
export const RIGHT: Side = { sh: L.RSH, el: L.REL, wr: L.RWR, hip: L.RHIP, kn: L.RKN, an: L.RAN, ear: L.REAR }

/** The visibility the model gives a point, 1 when it gives none (a synthetic test pose). */
export const vis = (p: Pt | undefined): number => (p ? (p.visibility ?? 1) : 0)

/** Whether every listed point is there and seen well enough to measure. */
export function seen(pts: readonly Pt[], idx: readonly number[], min = 0.5): boolean {
  return idx.every(i => vis(pts[i]) >= min)
}

export const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z ?? 0) + (b.z ?? 0)) / 2, visibility: Math.min(vis(a), vis(b)) })

export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0))

/** The distance in the picture only (x and y), for widths seen from the front. */
export const dist2 = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)

const DEG = 180 / Math.PI

/** The angle at b between a and c, in degrees (0 to 180), in 3D when the points carry z. */
export function angle(a: Pt, b: Pt, c: Pt): number {
  const ux = a.x - b.x, uy = a.y - b.y, uz = (a.z ?? 0) - (b.z ?? 0)
  const vx = c.x - b.x, vy = c.y - b.y, vz = (c.z ?? 0) - (b.z ?? 0)
  const nu = Math.hypot(ux, uy, uz), nv = Math.hypot(vx, vy, vz)
  if (!nu || !nv) return 180
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (nu * nv)))
  return Math.acos(cos) * DEG
}

/** The same angle seen in the picture only, ignoring depth. */
export function angle2(a: Pt, b: Pt, c: Pt): number {
  return angle({ x: a.x, y: a.y }, { x: b.x, y: b.y }, { x: c.x, y: c.y })
}

/**
 * How far p sits off the straight line from a to c, as a share of that line's length, signed:
 * positive when p is below the line in the picture (y grows downwards), so a hip that sags in a
 * plank reads positive and one pushed up reads negative. 0 when a and c are the same point.
 */
export function offLine(a: Pt, p: Pt, c: Pt): number {
  const dx = c.x - a.x, dy = c.y - a.y
  const len = Math.hypot(dx, dy)
  if (!len) return 0
  // The cross product is the signed area; divided by the length it is the distance to the line.
  let d = ((p.x - a.x) * dy - (p.y - a.y) * dx) / len
  // Which side is "below" depends on which way the line runs; make below positive either way.
  if (dx < 0) d = -d
  return -d / len
}

/** The tilt of the line from a to b against the horizontal, in degrees (0 flat, 90 upright). */
export function tilt(a: Pt, b: Pt): number {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y)
  return Math.atan2(dy, dx) * DEG
}

/**
 * How much higher b is than a in the picture, in degrees of the line between them: positive
 * when b is above a (y grows downwards). An incline push-up has the shoulders above the feet.
 */
export function rise(a: Pt, b: Pt): number {
  const dx = Math.abs(b.x - a.x)
  return Math.atan2(a.y - b.y, dx) * DEG
}

/** The side of the body the camera sees better, by the visibility of the listed joints. */
export function nearSide(pts: readonly Pt[], keys: readonly (keyof Side)[] = ['sh', 'el', 'wr', 'hip', 'kn', 'an']): Side {
  const score = (s: Side) => keys.reduce((n, k) => n + vis(pts[s[k]]), 0)
  return score(LEFT) >= score(RIGHT) ? LEFT : RIGHT
}

/** An exponential moving average step: keeps the read steady through the model's jitter. */
export function ema(prev: number | null, next: number, alpha = 0.5): number {
  return prev == null || !Number.isFinite(prev) ? next : prev + alpha * (next - prev)
}

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

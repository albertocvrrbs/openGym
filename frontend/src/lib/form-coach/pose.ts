// Form check pose reader (lib/form-coach): the camera picture in, 33 body points out.
//
// MediaPipe's pose landmarker runs on the phone, in the page: nothing of the picture leaves it.
// The library is loaded only when someone opens the form check (a dynamic import, so the rest of
// the app never carries it). Its WebAssembly runtime ships with the build under ./mediapipe/
// (vite.config.js copies it); the model file is fetched from Google's model storage the first
// time and kept by the browser's cache. VITE_POSE_MODEL points it elsewhere (a self-hosted copy).
//
// The graphics chip is tried first and the processor after it: some phones' WebGL refuses.

import type { PoseLandmarker } from '@mediapipe/tasks-vision'
import type { Frame } from './analyzers.ts'
import type { Pt } from './geometry.ts'

export type ModelSize = 'lite' | 'full'

const MODEL = (size: ModelSize) =>
  `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${size}/float16/latest/pose_landmarker_${size}.task`

const envModel = (): string => {
  try { return String((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_POSE_MODEL || '') } catch { return '' }
}

/** Where the WebAssembly runtime is: beside the app's index.html, whatever path it is served under. */
export const wasmBase = (): string => new URL('mediapipe/', document.baseURI).href

export interface PoseReader {
  /** Reads one video frame; null when no body is in it. */
  read(video: HTMLVideoElement, t: number): Frame | null
  close(): void
  /** 'GPU' or 'CPU', for the diagnostics line. */
  delegate: 'GPU' | 'CPU'
}

export async function createPoseReader(size: ModelSize = 'full'): Promise<PoseReader> {
  const vision = await import('@mediapipe/tasks-vision')
  const fileset = await vision.FilesetResolver.forVisionTasks(wasmBase())
  const modelAssetPath = envModel() || MODEL(size)
  const make = (delegate: 'GPU' | 'CPU') => vision.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  })
  let delegate: 'GPU' | 'CPU' = 'GPU'
  let lm: PoseLandmarker
  try { lm = await make('GPU') } catch { delegate = 'CPU'; lm = await make('CPU') }
  let lastT = -1
  return {
    delegate,
    read(video, t) {
      // The landmarker wants each timestamp later than the one before.
      const ts = t <= lastT ? lastT + 1 : t
      lastT = ts
      const res = lm.detectForVideo(video, ts)
      const img = res.landmarks[0]
      if (!img || !img.length) return null
      const world = res.worldLandmarks[0]
      const pts = (xs: { x: number; y: number; z: number; visibility?: number }[]): Pt[] =>
        xs.map(p => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility ?? 1 }))
      return { t: ts, img: pts(img), world: world && world.length ? pts(world) : null }
    },
    close() { try { lm.close() } catch { /* already gone */ } },
  }
}

/** The lines of the skeleton drawn over you: pairs of landmark indexes (face left out). */
export const BONES: readonly (readonly [number, number])[] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32],
  [15, 17], [15, 19], [16, 18], [16, 20],
]

/** The joints drawn as dots. */
export const JOINTS: readonly number[] = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]

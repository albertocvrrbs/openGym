// The form check (components/FormCoach.tsx): which set it is open for. One at a time, opened from
// an exercise's menu in the workout and closed by the screen itself. Not persisted: the camera is
// never switched back on by a reload.
import { create } from 'zustand'
import type { CoachSpec } from '../lib/form-coach/catalog.ts'
import type { Summary } from '../lib/form-coach/summary.ts'

export interface FormCoachRequest {
  /** The exercise's name as the workout shows it. */
  name: string
  spec: CoachSpec
  /** What the set asks for: reps, or seconds for a hold. 0 when it asks for nothing. */
  target: number
  /** Writes the result into the set; absent when there is no set to write to. */
  onSave?: (s: Summary) => void
}

interface FormCoachState {
  req: FormCoachRequest | null
  open: (req: FormCoachRequest) => void
  close: () => void
}

export const useFormCoach = create<FormCoachState>(set => ({
  req: null,
  open: req => set({ req }),
  close: () => set({ req: null }),
}))

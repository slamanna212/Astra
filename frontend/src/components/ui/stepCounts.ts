/** One step's state in the "X of Y steps" pattern (DESIGN.md §5.1). */
export type StepState = 'done' | 'running' | 'failed' | 'pending';

export interface StepCounts {
  done: number;
  running: number;
  failed: number;
  /** Total steps known so far; anything not done/running/failed is pending. */
  total: number;
}

/** Above this many steps the bar switches from one segment per step to proportional sections. */
export const SEGMENT_LIMIT = 24;

export function countSteps(states: StepState[]): StepCounts {
  return {
    done: states.filter((s) => s === 'done').length,
    running: states.filter((s) => s === 'running').length,
    failed: states.filter((s) => s === 'failed').length,
    total: states.length,
  };
}


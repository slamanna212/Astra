export type Task = {
  turn_id: string;
  session_id: string;
  operation: string;
  status: 'queued' | 'running' | 'waiting' | 'failed' | 'completed' | 'cancelled';
  started_at: number;
  duration_ms: number;
  seq: number;
  /** Chat title from state.db (null when untitled). */
  title?: string | null;
  /** Tool step counts for this turn and the one running now. */
  steps?: { done: number; failed: number; running: number; total: number };
  step?: string | null;
  identity?: {
    provider?: string | null;
    model?: string | null;
    requested_provider?: string | null;
    requested_model?: string | null;
    quota?: Record<string, [number, number]>;
    issue?: string | null;
  } | null;
};

export function route(task: Task) {
  const id = task.identity;
  return id?.provider || id?.model ? `${id.provider ?? '?'} / ${id.model ?? '?'}` : 'not reported';
}

import type { StatusKey } from '../../../lib/status';
import type { ConnectedTask } from '../../../api/connected';
import type { StepCounts } from '../../../components/ui';

/**
 * Connected-task words folded onto the one status map (DESIGN.md §3.2).
 * Blocked and review need the user, so they are sand, not red: nothing has failed.
 */
const TASK: Record<string, { status: StatusKey; label: string }> = {
  open: { status: 'queued', label: 'Open' },
  running: { status: 'running', label: 'Running' },
  blocked: { status: 'waiting', label: 'Blocked' },
  review: { status: 'waiting', label: 'Needs review' },
  interrupted: { status: 'cancelled', label: 'Interrupted' },
  done: { status: 'completed', label: 'Done' },
};

export const TASK_STATUSES = Object.entries(TASK).map(([value, def]) => ({ value, label: def.label }));

export function taskStatus(value: string) {
  return TASK[value] ?? { status: 'queued' as StatusKey, label: value ? value[0]!.toUpperCase() + value.slice(1) : 'Open' };
}

const KIND: Record<string, string> = {
  plan: 'Plan', development: 'Development', research: 'Research', investigation: 'Investigation',
  incident: 'Incident', manual: 'Tracked', engineering: 'Engineering',
};
export const kindLabel = (kind: string) => KIND[kind] ?? (kind ? kind[0]!.toUpperCase() + kind.slice(1) : 'Task');

/** A scope item's own status word. */
export function itemStatus(row: Record<string, string>) {
  const word = (row.Status ?? '').trim().toLowerCase();
  if (row.Attention) return { status: 'waiting' as StatusKey, label: row.Attention };
  if (/^(done|completed?|finished|closed)$/.test(word)) return { status: 'completed' as StatusKey, label: 'Done' };
  if (/progress|running|active|current/.test(word)) return { status: 'running' as StatusKey, label: 'In progress' };
  if (word === 'blocked') return { status: 'waiting' as StatusKey, label: 'Blocked' };
  if (/fail/.test(word)) return { status: 'failed' as StatusKey, label: 'Failed' };
  return { status: 'queued' as StatusKey, label: 'Open' };
}

export function itemCounts(task: ConnectedTask): StepCounts | null {
  if (!task.items.length) return null;
  const states = task.items.map(row => itemStatus(row).status);
  return {
    total: states.length,
    done: states.filter(s => s === 'completed').length,
    running: states.filter(s => s === 'running').length,
    failed: states.filter(s => s === 'failed').length,
  };
}

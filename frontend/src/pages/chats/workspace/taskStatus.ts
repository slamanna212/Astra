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

const WORK: typeof TASK = {
  needs_review: TASK.review!,
  reached_stopping_point: { status: 'completed', label: 'Reached stopping point' },
  finished: { status: 'completed', label: 'Finished' },
  completed: { status: 'completed', label: 'Completed' },
  failed: { status: 'failed', label: 'Failed' },
  cancelled: { status: 'cancelled', label: 'Cancelled' },
};

export function deliveryLabel(value: string) {
  if (value === 'merged') return 'Merged, not deployed';
  if (value === 'pr') return 'Pull request';
  if (value === 'local') return 'Local delivery';
  return value ? taskStatus(value).label : '';
}

export function taskStatus(value: string) {
  return WORK[value] ?? TASK[value] ?? { status: 'queued' as StatusKey, label: value ? value[0]!.toUpperCase() + value.slice(1) : 'Open' };
}

const KIND: Record<string, string> = {
  plan: 'Plan', development: 'Development', research: 'Research', investigation: 'Investigation',
  incident: 'Incident', manual: 'Tracked', engineering: 'Engineering',
};
export const kindLabel = (kind: string) => KIND[kind] ?? (kind ? kind[0]!.toUpperCase() + kind.slice(1) : 'Task');

export function attentionReason(row: Record<string, string>) {
  const word = row.Status?.trim().toLowerCase();
  if (/^(done|completed?|finished|closed|cancelled|skipped)$/.test(word ?? '')) return '';
  const meaningful = (value?: string) => value?.trim() && !/^(none|no|n\/a|false|resolved|no blockers|[-—])\.?$/i.test(value.trim());
  if (meaningful(row.Attention)) return row.Attention!.trim();
  if (word === 'blocked' || meaningful(row.Blockers)) return 'Blocked';
  return word === 'review' ? 'Needs review' : '';
}

/** A scope item's own status word. */
export function itemStatus(row: Record<string, string>) {
  const word = (row.Status ?? '').trim().toLowerCase();

  if (/^(done|completed?|finished|closed)$/.test(word)) return { status: 'completed' as StatusKey, label: 'Done' };
  const action = attentionReason(row);
  if (action) return { status: 'waiting' as StatusKey, label: action };
  if (/progress|running|active|current/.test(word)) return { status: 'running' as StatusKey, label: 'In progress' };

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

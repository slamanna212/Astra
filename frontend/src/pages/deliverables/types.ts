export const ROOT = '/deliverables';
export const REVIEW = `${ROOT}/review`;

export type Revision = {
  id: string;
  path: string;
  session?: string | null;
  task?: string | null;
  /** SQLite CURRENT_TIMESTAMP, UTC: `2026-12-14 09:30:00`. */
  created: string;
  version: number;
  /** Bytes. */
  size?: number;
  session_title?: string | null;
};

/** `pr` set = review an already-open pull request in place; approving merges it. */
export type Proposal = { repo: string; base: string; head: string; title: string; pr?: number };
export type DiffLine = { text: string; old?: number; new?: number };
export type ReviewFile = { path: string; previous?: string; status: string; lines: DiffLine[] };
export type Decision = { id: string; sha: string; base_sha: string };
export type LoadedReview = Decision & {
  files: ReviewFile[];
  blockers: string[];
  /** Unix seconds; a decision after this is refused. */
  expires_at?: number;
  additions?: number;
  deletions?: number;
  pr?: number | null;
};
export type HistoryEntry = Decision & { proposal: Proposal; status: string; comment?: string; url?: string; created?: number };
/** Note key (`path new:12`, or `path` for a file-level note) → text. */
export type Notes = Record<string, string>;

export function createdAt(revision: Revision) {
  if (!revision.created) return 0;
  const parsed = Date.parse(`${revision.created.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed) ? 0 : parsed / 1000;
}

export function fileName(path: string) {
  return path.split('/').at(-1) ?? path;
}

/** `MD`, `JSON`, `TSX`: the file tile's label. */
export function extension(path: string) {
  const ext = fileName(path).split('.').at(-1);
  return ext && ext !== fileName(path) ? ext.toUpperCase().slice(0, 4) : 'TXT';
}

export function lineCounts(file: ReviewFile) {
  let additions = 0;
  let deletions = 0;
  for (const line of file.lines) {
    if (line.text.startsWith('+')) additions += 1;
    else if (line.text.startsWith('-')) deletions += 1;
  }
  return { additions, deletions };
}

/** One letter per GitHub file status: M A D R. */
export function statusLetter(status: string) {
  return ({ added: 'A', removed: 'D', deleted: 'D', renamed: 'R', copied: 'C' } as Record<string, string>)[status] ?? 'M';
}

/** Review history status → the status map. */
export function reviewStatus(status: string) {
  if (status === 'opened' || status === 'approved') return 'completed';
  if (status === 'changes requested' || status === 'ready' || status === 'pending' || status === 'opening') return 'waiting';
  if (status === 'blocked' || status === 'unverified') return 'failed';
  return 'cancelled';
}

/** A line diff of two texts (LCS), for comparing artifact revisions. Inputs over 2,000 lines fall back to whole-text replace. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  if (a.length > 2000 || b.length > 2000) {
    return [...a.map((text, i) => ({ text: `-${text}`, old: i + 1 })), ...b.map((text, i) => ({ text: `+${text}`, new: i + 1 }))];
  }
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ text: ` ${a[i]}`, old: i + 1, new: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ text: `-${a[i]}`, old: i + 1 });
      i++;
    } else {
      out.push({ text: `+${b[j]}`, new: j + 1 });
      j++;
    }
  }
  while (i < a.length) out.push({ text: `-${a[i]}`, old: ++i });
  while (j < b.length) out.push({ text: `+${b[j]}`, new: ++j });
  return out;
}

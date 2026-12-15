import { useEffect, useMemo, useState } from 'react';
import { Anchor, Button, Drawer, Group, Modal, Stack, Text, Textarea, TextInput, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconGitPullRequest, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { apiFetch } from '../../api/client';
import { EmptyState, ListGroup, ListRow, Notice, StatusIcon } from '../../components/ui';
import { useContextAction } from '../../layout/contextAction';
import { DiffView } from './ReviewDiff';
import {
  REVIEW, lineCounts, reviewStatus, statusLetter,
  type HistoryEntry, type LoadedReview, type Notes, type Proposal,
} from './types';
import classes from './Deliverables.module.css';

const LIMIT = 4000;

function paths(text: string) {
  return text.split('\n').map((p) => p.trim()).filter(Boolean);
}

function shortPath(path: string) {
  const parts = path.split('/');
  return parts.length > 2 ? parts.slice(-2).join('/') : path;
}

/** `12:41` left until the review expires; null once it has. */
function useCountdown(expiresAt: number | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  if (!expiresAt) return undefined;
  const left = Math.max(0, Math.round(expiresAt - now / 1000));
  return left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : null;
}

function NewReview({
  opened,
  onClose,
  initial,
  onLoad,
  loading,
  error,
}: {
  opened: boolean;
  onClose: () => void;
  initial: Proposal;
  onLoad: (proposal: Proposal, intended: string[], deletions: string[]) => void;
  loading: boolean;
  error: Error | null;
}) {
  const [form, setForm] = useState(initial);
  const [intended, setIntended] = useState('');
  const [deletions, setDeletions] = useState('');
  const labels: Record<'repo' | 'base' | 'head' | 'title', string> = { repo: 'Repository', base: 'Base branch', head: 'Head branch', title: 'Pull request title' };
  const ready = [form.repo, form.base, form.head, form.title].every((v) => v.trim());
  return (
    <Modal opened={opened} onClose={onClose} title="New review" centered size="lg">
      <Stack>
        {form.pr && (
          <Notice title={`Pull request #${form.pr}`}>
            Reviewing the open PR. Request changes posts your notes on it; approving merges it at the reviewed commit.
          </Notice>
        )}
        <Group grow>
          <TextInput label={labels.repo} value={form.repo} onChange={(e) => setForm({ ...form, repo: e.currentTarget.value })} data-autofocus />
          <TextInput label={labels.title} value={form.title} onChange={(e) => setForm({ ...form, title: e.currentTarget.value })} />
        </Group>
        <Group grow>
          <TextInput label={labels.head} value={form.head} onChange={(e) => setForm({ ...form, head: e.currentTarget.value })} />
          <TextInput label={labels.base} value={form.base} onChange={(e) => setForm({ ...form, base: e.currentTarget.value })} />
        </Group>
        <Textarea
          label="Intended paths"
          description={form.pr
            ? 'Optional for an open PR. If you list paths, anything else blocks approval.'
            : 'One per line, including deletions and both sides of renames. Anything else blocks approval.'}
          autosize
          minRows={3}
          value={intended}
          onChange={(e) => setIntended(e.currentTarget.value)}
        />
        <Textarea
          label="Expected deletions"
          description="Repeat only the paths to remove."
          autosize
          minRows={1}
          value={deletions}
          onChange={(e) => setDeletions(e.currentTarget.value)}
        />
        {error && <Notice status="failed">{error.message}</Notice>}
        <Group justify="flex-end">
          <Button variant="subtle" color="gray" onClick={onClose}>Cancel</Button>
          <Button
            loading={loading}
            disabled={!ready}
            onClick={() => onLoad(form, paths(intended), paths(deletions))}
          >
            Load diff
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function History({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const history = useQuery({ queryKey: [REVIEW, 'history'], enabled: opened, queryFn: () => apiFetch<HistoryEntry[]>(`${REVIEW}/history`) });
  return (
    <Drawer opened={opened} onClose={onClose} title="Review history" position="right" size="md">
      {history.error && <Notice status="failed">{history.error.message}</Notice>}
      {history.data && !history.data.length && <Text size="sm" c="dimmed">No reviews yet.</Text>}
      {!!history.data?.length && (
        <ListGroup label="Review history">
          {history.data.map((row) => (
            <ListRow
              key={row.id}
              icon={<StatusIcon status={reviewStatus(row.status)} />}
              title={row.proposal.title}
              meta={
                <>
                  <span className={classes.mono}>{row.proposal.repo} · {row.sha.slice(0, 7)}</span> · {row.status}
                  {row.comment && <div className={classes.historyComment}>{row.comment}</div>}
                </>
              }
              trailing={row.url ? <Anchor href={row.url} target="_blank" rel="noreferrer noopener" size="xs">View PR ↗</Anchor> : undefined}
            />
          ))}
        </ListGroup>
      )}
    </Drawer>
  );
}

function RequestChanges({
  opened,
  onClose,
  initial,
  onSend,
  loading,
}: {
  opened: boolean;
  onClose: () => void;
  initial: string;
  onSend: (message: string) => void;
  loading: boolean;
}) {
  const [message, setMessage] = useState(initial);
  return (
    <Modal opened={opened} onClose={onClose} title="Request changes" centered size="lg">
      <Stack>
        <Textarea
          label="Change request"
          description="Saved in Astra with this review. Your notes are included; edit before sending."
          autosize
          minRows={5}
          value={message}
          onChange={(e) => setMessage(e.currentTarget.value)}
          error={message.length > LIMIT ? `Shorten to ${LIMIT.toLocaleString()} characters.` : undefined}
          data-autofocus
        />
        <Group justify="flex-end">
          <Button variant="subtle" color="gray" onClick={onClose}>Cancel</Button>
          <Button loading={loading} disabled={!message.trim() || message.length > LIMIT} onClick={() => onSend(message.trim())}>
            Request changes
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export function ReviewTab({
  active,
  onPending,
  historyOpen,
  setHistoryOpen,
}: {
  active: boolean;
  onPending: (pending: boolean) => void;
  historyOpen: boolean;
  setHistoryOpen: (open: boolean) => void;
}) {
  const [params] = useSearchParams();
  const phone = useMediaQuery('(max-width: 48em)');
  const prefill = params.get('head');
  const [creating, setCreating] = useState(Boolean(prefill));
  const [asking, setAsking] = useState(false);
  const [proposal, setProposal] = useState<Proposal>({
    repo: params.get('repo') ?? 'slamanna212/',
    base: params.get('base') ?? 'main',
    head: prefill ?? '',
    title: params.get('title') ?? '',
    ...(Number(params.get('pr')) > 0 ? { pr: Number(params.get('pr')) } : {}),
  });
  const [notes, setNotes] = useState<Notes>({});
  const [fileIndex, setFileIndex] = useState(0);
  const [outcome, setOutcome] = useState<{ url?: string; changes?: boolean; merged?: string } | null>(null);
  useContextAction(active ? { label: 'New review', icon: IconPlus, onClick: () => setCreating(true) } : null);

  const diff = useMutation({
    mutationFn: (input: { proposal: Proposal; intended: string[]; deletions: string[] }) =>
      apiFetch<LoadedReview>(`${REVIEW}/diff`, { method: 'POST', body: { ...input.proposal, intended: input.intended, deletions: input.deletions } }),
    onSuccess: () => {
      setNotes({});
      setFileIndex(0);
      setOutcome(null);
      setCreating(false);
    },
  });
  const decide = useMutation({
    mutationFn: (input: { action: 'changes' | 'approve'; comment?: string }) => {
      const { id, sha, base_sha } = diff.data!;
      return apiFetch<{ url?: string; comment?: string; merged?: string }>(`${REVIEW}/${input.action}`, {
        method: 'POST',
        body: { id, sha, base_sha, comment: input.comment },
      });
    },
    onSuccess: (result, input) => {
      setOutcome(input.action === 'approve' ? { url: result.url, merged: result.merged } : { changes: true, url: result.url });
      setAsking(false);
      setNotes({});
    },
  });
  const review = diff.data;
  const pending = Boolean(review && !outcome);
  useEffect(() => onPending(pending), [pending, onPending]);
  const left = useCountdown(review?.expires_at);
  const expired = left === null;
  const filled = Object.entries(notes).filter(([, v]) => v.trim());
  const noteText = filled.map(([where, text]) => `${where} — ${text.trim()}`).join('\n\n');
  const totals = useMemo(() => {
    if (!review) return { additions: 0, deletions: 0 };
    if (review.additions != null && review.deletions != null) return { additions: review.additions, deletions: review.deletions };
    return review.files.map(lineCounts).reduce((a, b) => ({ additions: a.additions + b.additions, deletions: a.deletions + b.deletions }), { additions: 0, deletions: 0 });
  }, [review]);
  const busy = decide.isPending || diff.isPending;
  const file = review?.files[Math.min(fileIndex, review.files.length - 1)];

  const modals = (
    <>
      <NewReview
        key={creating ? 'new-open' : 'new-closed'}
        opened={creating}
        onClose={() => setCreating(false)}
        initial={proposal}
        loading={diff.isPending}
        error={diff.error}
        onLoad={(next, intended, deletions) => {
          setProposal(next);
          diff.mutate({ proposal: next, intended, deletions });
        }}
      />
      <History opened={historyOpen} onClose={() => setHistoryOpen(false)} />
      {review && (
        <RequestChanges
          key={asking ? 'ask-open' : 'ask-closed'}
          opened={asking}
          onClose={() => setAsking(false)}
          initial={noteText}
          loading={decide.isPending}
          onSend={(comment) => decide.mutate({ action: 'changes', comment })}
        />
      )}
    </>
  );

  if (!review) {
    return (
      <Stack>
        {modals}
        <EmptyState
          icon={<IconGitPullRequest size={18} />}
          title="No review open"
          action={<Button size="xs" variant="light" onClick={() => setCreating(true)}>New review</Button>}
        >
          Load a branch's diff against its base to read it, note lines, and approve or send it back. Approving a branch opens a pull request; approving an open PR merges it.
        </EmptyState>
      </Stack>
    );
  }

  return (
    <Stack gap="md" className={classes.reviewStack}>
      {modals}
      <div className={classes.reviewHead}>
        <StatusIcon status={outcome ? (outcome.url ? 'completed' : 'waiting') : review.blockers.length ? 'failed' : 'waiting'} />
        <div className={classes.reviewTitle}>
          <div className={classes.name}>{proposal.title}</div>
          <div className={classes.mono}>
            {!phone && <>{proposal.repo} · </>}{proposal.head} @ {review.sha.slice(0, 7)} → {proposal.base}
          </div>
        </div>
        <div className={classes.reviewStats}>
          <span>{review.files.length} file{review.files.length === 1 ? '' : 's'}</span>
          <span className={classes.added}>+{totals.additions}</span>
          <span className={classes.removed}>−{totals.deletions}</span>
          {!outcome && left !== undefined && (
            <span className={classes.expiry} data-expired={expired || undefined}>
              {expired ? 'Expired' : <>Expires in <b>{left}</b></>}
            </span>
          )}
        </div>
      </div>
      {review.blockers.length > 0 && (
        <Notice status="failed" title="Approval blocked">
          {review.blockers.map((reason) => <div key={reason}>{reason}</div>)}
        </Notice>
      )}
      {expired && !outcome && (
        <Notice action={<Button size="xs" variant="light" color="sand" onClick={() => setCreating(true)}>Reload diff</Button>}>
          This review expired after 15 minutes. Reload the diff to decide on the current commit.
        </Notice>
      )}
      {outcome?.url && !outcome.changes && (
        <Notice status="completed" action={<Anchor href={outcome.url} target="_blank" rel="noreferrer noopener" size="sm">View PR ↗</Anchor>}>
          {outcome.merged
            ? <>Merged PR #{proposal.pr} at {review.sha.slice(0, 7)} as {outcome.merged.slice(0, 7)}.</>
            : <>Pull request opened from a new branch at {review.sha.slice(0, 7)}. Nothing was merged.</>}
        </Notice>
      )}
      {outcome && !outcome.url && !outcome.changes && <Notice status="failed">Approved, but the pull request couldn't be confirmed. Check History.</Notice>}
      {outcome?.changes && (
        <Notice status="completed" action={outcome.url ? <Anchor href={outcome.url} target="_blank" rel="noreferrer noopener" size="sm">View comment ↗</Anchor> : undefined}>
          {outcome.url ? <>Change request posted on PR #{proposal.pr}.</> : 'Change request saved with this review.'}
        </Notice>
      )}
      {decide.error && <Notice status="failed">{decide.error.message}</Notice>}

      <div className={classes.reviewBody}>
        <div className={classes.changedFiles} role="list" aria-label="Changed files">
          {review.files.map((f, index) => {
            const counts = lineCounts(f);
            const letter = statusLetter(f.status);
            return (
              <UnstyledButton
                key={`${f.path}-${index}`}
                role="listitem"
                className={classes.changedFile}
                data-selected={index === fileIndex || undefined}
                onClick={() => setFileIndex(index)}
              >
                <span className={classes.letter} data-letter={letter}>{letter}</span>
                <span className={classes.changedPath} data-deleted={letter === 'D' || undefined} title={f.path}>{shortPath(f.path)}</span>
                <span className={classes.counts}>
                  {counts.additions > 0 && <span className={classes.added}>+{counts.additions}</span>}
                  {counts.deletions > 0 && <span className={classes.removed}>−{counts.deletions}</span>}
                </span>
              </UnstyledButton>
            );
          })}
        </div>
        {file && <DiffView key={file.path} file={file} notes={outcome ? undefined : notes} update={setNotes} busy={busy || expired} />}
      </div>

      {!outcome && (
        <div className={classes.decisionBar}>
          <Text size="xs" c="dimmed" className={classes.decisionText}>
            {review.pr
              ? <>Approving merges PR #{review.pr} at <b>{review.sha.slice(0, 7)}</b> through Voyager. New commits since this diff block the merge.
                {proposal.repo.toLowerCase() === 'slamanna212/homelabargocd' &&
                  <strong> Argo CD may deploy these changes automatically after merge.</strong>}</>
              : <>Approving creates a branch at <b>{review.sha.slice(0, 7)}</b> and opens a PR through Voyager. It doesn't merge.</>}
            {filled.length > 0 && <> {filled.length} note{filled.length === 1 ? '' : 's'} will go with a change request.</>}
          </Text>
          <Group gap={8} wrap="nowrap" className={classes.decisionButtons}>
            <Button variant="light" disabled={busy || expired} onClick={() => setAsking(true)}>Request changes</Button>
            <Button
              disabled={busy || expired || review.blockers.length > 0 || filled.length > 0}
              title={filled.length ? 'Notes go with a change request; remove them to approve.' : undefined}
              loading={decide.isPending && decide.variables?.action === 'approve'}
              onClick={() => decide.mutate({ action: 'approve' })}
            >
              {review.pr ? (phone ? 'Merge' : 'Approve and merge') : phone ? 'Approve' : 'Approve and create PR'}
            </Button>
          </Group>
        </div>
      )}
    </Stack>
  );
}

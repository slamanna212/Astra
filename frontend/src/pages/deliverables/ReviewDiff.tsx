import { Fragment, useState } from 'react';
import { Button, Pagination, Text, Textarea, UnstyledButton } from '@mantine/core';
import type { DiffLine, Notes, ReviewFile } from './types';
import classes from './Deliverables.module.css';

const PAGE = 200;

/** The note key for a line: `path new:12` (or `old:` for a removed line). */
function noteKey(file: ReviewFile, line: DiffLine) {
  const side = line.new ? 'new' : 'old';
  const path = side === 'old' && file.previous ? file.previous : file.path;
  return `${path} ${side}:${line[side]}`;
}

function NoteBox({ label, value, busy, onChange }: { label: string; value: string; busy: boolean; onChange: (value: string | null) => void }) {
  return (
    <div className={classes.note}>
      <Textarea
        aria-label={`Note on ${label}`}
        placeholder="Your note…"
        autosize
        minRows={1}
        disabled={busy}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        variant="unstyled"
        // A note is opened on purpose: put the cursor in it.
        autoFocus
      />
      <Button size="compact-xs" variant="subtle" color="gray" disabled={busy} onClick={() => onChange(null)}>Remove</Button>
    </div>
  );
}

/**
 * One file's diff (DESIGN.md §6.7): path header with Add note, then numbered lines,
 * red removed / green added. Click a line number to note that line; notes sit under it.
 * Without `notes` it's read-only (artifact compare).
 */
export function DiffView({
  file,
  notes,
  update,
  busy = false,
}: {
  file: ReviewFile;
  notes?: Notes;
  update?: (notes: Notes) => void;
  busy?: boolean;
}) {
  const [page, setPage] = useState(1);
  const pages = Math.ceil(file.lines.length / PAGE);
  const lines = file.lines.slice((page - 1) * PAGE, page * PAGE);
  const set = (key: string, value: string | null) => {
    if (!notes || !update) return;
    const next = { ...notes };
    if (value === null) delete next[key];
    else next[key] = value;
    update(next);
  };
  return (
    <div className={classes.diffPanel}>
      <div className={classes.diffHead}>
        <span className={classes.diffPath}>{file.previous ? `${file.previous} → ` : ''}{file.path}</span>
        {notes && (
          <UnstyledButton className={classes.link} disabled={busy} onClick={() => set(file.path, notes[file.path] ?? '')}>
            Add note
          </UnstyledButton>
        )}
      </div>
      {notes && file.path in notes && (
        <NoteBox label={file.path} value={notes[file.path]!} busy={busy} onChange={(value) => set(file.path, value)} />
      )}
      {!file.lines.length ? (
        <Text size="sm" c="dimmed" p="md">No patch for this file (binary, too large, or a pure rename).</Text>
      ) : (
        <div className={classes.diffBody} role="table" aria-label={file.path}>
          {lines.map((line, index) => {
            const sign = line.text[0];
            const kind = sign === '+' ? 'add' : sign === '-' ? 'del' : line.text.startsWith('@@') ? 'hunk' : 'ctx';
            const key = kind === 'hunk' ? null : noteKey(file, line);
            return (
              <Fragment key={index}>
                <div className={classes.diffLine} data-kind={kind} role="row">
                  {key && notes ? (
                    <UnstyledButton
                      className={classes.lineNo}
                      disabled={busy}
                      aria-label={`Add note on ${key}`}
                      onClick={() => set(key, notes[key] ?? '')}
                    >
                      {line.new ?? line.old}
                    </UnstyledButton>
                  ) : (
                    <span className={classes.lineNo}>{kind === 'hunk' ? '' : line.new ?? line.old}</span>
                  )}
                  <code className={classes.lineText}>{line.text}</code>
                </div>
                {key && notes && key in notes && (
                  <NoteBox label={key} value={notes[key]!} busy={busy} onChange={(value) => set(key, value)} />
                )}
              </Fragment>
            );
          })}
        </div>
      )}
      {pages > 1 && <Pagination size="sm" m="sm" total={pages} value={page} onChange={setPage} />}
    </div>
  );
}

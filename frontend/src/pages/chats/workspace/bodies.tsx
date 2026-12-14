import { ActionIcon, Badge, Button, Checkbox, Group, SegmentedControl, Text, TextInput, UnstyledButton } from '@mantine/core';
import { IconCheck, IconChevronLeft, IconChevronRight, IconGitPullRequest, IconSearch } from '@tabler/icons-react';
import { Link } from 'react-router';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { isStatusWord, statusOf } from '../../../lib/status';
import type { Row } from './cards';
import { chartSeries, field, healthWord, hostOf, itemState, kilo, num, PAGE_SIZE, rowTitle } from './rowFields';
import classes from './RichCard.module.css';

export interface Selection {
  picked: number[];
  setPicked: (next: number[]) => void;
}

const colorVar = (word: string) => ({ '--word-color': statusOf(word).token } as CSSProperties);

function toggle(picked: number[], index: number, on: boolean) {
  return on ? [...new Set([...picked, index])] : picked.filter((i) => i !== index);
}

function RowCheck({ index, selection, round }: { index: number; selection: Selection; round?: boolean }) {
  return (
    <span className={classes.pick}>
      <Checkbox
        size="xs"
        radius={round ? 'xl' : undefined}
        aria-label={`Select row ${index + 1}`}
        checked={selection.picked.includes(index)}
        onChange={(event) => selection.setPicked(toggle(selection.picked, index, event.currentTarget.checked))}
      />
    </span>
  );
}

/** `1–8 of 41` with previous/next. */
export function Pager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  if (total <= PAGE_SIZE) return null;
  const from = page * PAGE_SIZE + 1;
  const to = Math.min(total, from + PAGE_SIZE - 1);
  return (
    <div className={classes.pager}>
      <span>{from}–{to} of {total}</span>
      <ActionIcon size={22} variant="subtle" color="gray" aria-label="Previous page" disabled={!page} onClick={() => onPage(page - 1)}>
        <IconChevronLeft size={13} />
      </ActionIcon>
      <ActionIcon size={22} variant="subtle" color="gray" aria-label="Next page" disabled={to >= total} onClick={() => onPage(page + 1)}>
        <IconChevronRight size={13} />
      </ActionIcon>
    </div>
  );
}

export function FilterInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className={classes.toolbar}>
      <TextInput
        size="xs"
        style={{ flex: 1 }}
        leftSection={<IconSearch size={13} />}
        placeholder="Filter rows"
        aria-label="Filter rows"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </div>
  );
}

/** A bare http(s) URL without credentials, else null. */
function safeUrl(value: string): URL | null {
  if (!/^https?:\/\/[^\s]+$/i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

function Cell({ value }: { value: string }) {
  const url = safeUrl(value);
  if (url) return <a className={classes.link} href={url.href} rel="noreferrer noopener" target="_blank">{url.hostname} ↗</a>;
  if (value.length < 24 && isStatusWord(value)) {
    return <span className={classes.statusWord} style={colorVar(value)}>{value}</span>;
  }
  return value.length > 140 ? <details><summary>{value.slice(0, 100)}…</summary>{value}</details> : <>{value}</>;
}

/** Visible rows after filter, with their index into `rows`. */
function useFiltered(rows: Row[]) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const needle = query.toLowerCase();
  const visible = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => !needle || Object.values(row).join(' ').toLowerCase().includes(needle));
  return {
    query,
    setQuery: (value: string) => { setQuery(value); setPage(0); },
    page,
    setPage,
    visible,
    shown: visible.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE),
  };
}

/** Fallback table: anything without its own body. */
export function TableBody({ rows, selection }: { rows: Row[]; selection: Selection }) {
  const filtered = useFiltered(rows);
  const [sort, setSort] = useState({ key: '', dir: 1 });
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const ordered = sort.key
    ? [...filtered.visible].sort((a, b) => sort.dir * String(a.row[sort.key] ?? '').localeCompare(String(b.row[sort.key] ?? ''), undefined, { numeric: true }))
    : filtered.visible;
  const shown = ordered.slice(filtered.page * PAGE_SIZE, filtered.page * PAGE_SIZE + PAGE_SIZE);
  const allPicked = !!ordered.length && ordered.every((x) => selection.picked.includes(x.index));
  return (
    <>
      {rows.length > 5 && <FilterInput value={filtered.query} onChange={filtered.setQuery} />}
      <div className={classes.tableWrap}>
        <table className={classes.table} data-picking={selection.picked.length > 0 || undefined}>
          <thead>
            <tr>
              <th className={classes.checkCell}>
                <span className={classes.pick}>
                  <Checkbox
                    size="xs"
                    aria-label="Select filtered rows"
                    checked={allPicked}
                    onChange={(event) => selection.setPicked(event.currentTarget.checked
                      ? [...new Set([...selection.picked, ...ordered.map((x) => x.index)])]
                      : selection.picked.filter((i) => !ordered.some((x) => x.index === i)))}
                  />
                </span>
              </th>
              {columns.map((key) => (
                <th key={key} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  <UnstyledButton
                    className={classes.sortButton}
                    onClick={() => {
                      setSort({ key, dir: sort.key === key ? -sort.dir : 1 });
                      filtered.setPage(0);
                    }}
                  >
                    {key}{sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                  </UnstyledButton>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ row, index }) => (
              <tr key={index} data-selected={selection.picked.includes(index) || undefined}>
                <td className={classes.checkCell}><RowCheck index={index} selection={selection} /></td>
                {columns.map((key) => (
                  <td key={key}><Cell value={Object.hasOwn(row, key) ? row[key]! : ''} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={filtered.page} total={ordered.length} onPage={filtered.setPage} />
    </>
  );
}

/** Homelab apps: name + namespace · health · sync · restarts. */
export function DeploymentBody({ rows, selection }: { rows: Row[]; selection: Selection }) {
  const filtered = useFiltered(rows);
  return (
    <>
      <FilterInput value={filtered.query} onChange={filtered.setQuery} />
      <div className={classes.list} data-picking={selection.picked.length > 0 || undefined}>
        {filtered.shown.map(({ row, index }) => {
          const health = healthWord(row);
          const sync = field(row, 'sync');
          const restarts = num(field(row, 'restarts'));
          return (
            <div key={index} className={`${classes.row} ${classes.deployRow}`} data-selected={selection.picked.includes(index) || undefined}>
              <RowCheck index={index} selection={selection} />
              <span className={classes.rowTitle}>
                {rowTitle(row)}
                {field(row, 'namespace') && <span className={classes.mono}> {field(row, 'namespace')}</span>}
              </span>
              <span className={classes.health} style={colorVar(health ?? 'queued')}>
                {health && <><span className={classes.dot} />{health}</>}
              </span>
              <span className={`${classes.mono} ${classes.sync}`}>{sync ?? ''}</span>
              <span className={classes.restarts} data-bad={(restarts ?? 0) > 0 || undefined}>{restarts ?? ''}</span>
            </div>
          );
        })}
      </div>
      <Pager page={filtered.page} total={filtered.visible.length} onPage={filtered.setPage} />
    </>
  );
}

/** Plan and tracker: a checklist. Done is checked and dim, current has a teal ring, open is selectable. */
export function ChecklistBody({ rows, selection, round, due }: { rows: Row[]; selection: Selection; round?: boolean; due?: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className={classes.list} data-picking={selection.picked.length > 0 || undefined}>
      {rows.map((row, index) => {
        const state = itemState(row);
        const when = due ? field(row, 'due', 'due_date', 'deadline') : undefined;
        const overdue = when && state !== 'done' && when.slice(0, 10) < today;
        const detail = field(row, 'detail', 'description', 'summary', 'priority');
        return (
          <div key={index} className={classes.row} data-dim={state === 'done' || undefined} data-selected={selection.picked.includes(index) || undefined}>
            {state === 'done'
              ? <span className={classes.doneMark} role="img" aria-label="Done"><IconCheck size={15} stroke={2.2} /></span>
              : state === 'current' && !round
                ? <span className={classes.ring} role="img" aria-label="In progress" />
                : <Checkbox
                    size="xs"
                    radius={round ? 'xl' : undefined}
                    aria-label={`Select row ${index + 1}`}
                    checked={selection.picked.includes(index)}
                    onChange={(event) => selection.setPicked(toggle(selection.picked, index, event.currentTarget.checked))}
                  />}
            <span className={classes.rowTitle}>
              {rowTitle(row)}
              {detail && detail !== rowTitle(row) && <Text span size="xs" c="dimmed"> · {detail}</Text>}
            </span>
            <span className={classes.aside}>
              {state === 'current' && <Text span size="xs" c="var(--astra-primary-text)">in progress</Text>}
              {when && (
                <Badge size="sm" variant="light" color={overdue ? 'red' : 'graphite'}>
                  {overdue ? 'overdue' : `due ${when.slice(0, 10)}`}
                </Badge>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Test results: passed / failed / skipped metrics and a proportional bar. */
export function TestsBody({ rows }: { rows: Row[] }) {
  const totals = { passed: 0, failed: 0, skipped: 0 };
  for (const row of rows) {
    const result = (field(row, 'result') ?? '').toLowerCase();
    const count = num(field(row, 'count')) ?? 0;
    // The adapter keeps every match; the last summary line per kind wins.
    if (result === 'passed' || result === 'xpassed') totals.passed = count;
    else if (result === 'failed' || result.startsWith('error')) totals.failed = Math.max(totals.failed, count);
    else if (result === 'skipped' || result === 'xfailed') totals.skipped = count;
  }
  const total = totals.passed + totals.failed + totals.skipped || 1;
  const metric = (label: string, value: number, color: string) => (
    <div>
      <div className={classes.metricValue} style={{ color }}>{value}</div>
      <div className={classes.metricLabel}>{label}</div>
    </div>
  );
  return (
    <>
      <div className={classes.metrics}>
        {metric('passed', totals.passed, 'var(--astra-ok)')}
        {metric('failed', totals.failed, totals.failed ? 'var(--astra-danger)' : 'var(--astra-text)')}
        {metric('skipped', totals.skipped, 'var(--astra-text-dim)')}
      </div>
      <div className={classes.testBar} role="img" aria-label={`${totals.passed} passed, ${totals.failed} failed, ${totals.skipped} skipped`}>
        {totals.passed > 0 && <span style={{ flex: totals.passed / total, background: 'var(--astra-ok)' }} />}
        {totals.failed > 0 && <span style={{ flex: totals.failed / total, background: 'var(--astra-danger)' }} />}
        {totals.skipped > 0 && <span style={{ flex: totals.skipped / total, background: 'var(--astra-border-strong)' }} />}
      </div>
    </>
  );
}

/** Alerts: severity pill · name · mono detail. */
export function IncidentBody({ rows, selection }: { rows: Row[]; selection: Selection }) {
  return (
    <div className={classes.list} data-picking={selection.picked.length > 0 || undefined}>
      {rows.map((row, index) => {
        const severity = (field(row, 'severity', 'level', 'priority') ?? '').toLowerCase();
        const color = /crit|high|error|page/.test(severity) ? 'red' : /warn|medium/.test(severity) ? 'sand' : 'graphite';
        return (
          <div key={index} className={classes.row} data-selected={selection.picked.includes(index) || undefined}>
            <RowCheck index={index} selection={selection} />
            <span className={classes.rowTitle}>
              <Group gap={8} wrap="nowrap">
                {severity && <Badge size="sm" variant="light" color={color}>{severity}</Badge>}
                <span>{rowTitle(row)}</span>
              </Group>
              {field(row, 'detail', 'summary', 'description', 'node', 'namespace') && (
                <div className={classes.mono}>{field(row, 'detail', 'summary', 'description', 'node', 'namespace')}</div>
              )}
            </span>
            <span className={classes.mono}>{field(row, 'since', 'last', 'updated_at', 'created_at') ?? ''}</span>
          </div>
        );
      })}
    </div>
  );
}

export function MetricSwitch({ keys, value, onChange }: { keys: string[]; value: string; onChange: (key: string) => void }) {
  if (keys.length < 2) return null;
  return <SegmentedControl size="xs" aria-label="Metric" value={value} onChange={onChange} data={keys} />;
}

/** Horizontal bars: mono label · 8px bar · value. Negative values grow left in danger. */
export function ChartBody({ rows, metric, onReference }: { rows: Row[]; metric: string; onReference: (text: string) => void }) {
  const [selected, setSelected] = useState('');
  const { label } = chartSeries(rows);
  const points = rows.flatMap((row) => {
    const value = num(row[metric]);
    return value === null ? [] : [{ name: row[label] ?? '', value, raw: row[metric]! }];
  });
  const max = Math.max(1, ...points.map((p) => Math.abs(p.value)));
  const signed = points.some((p) => p.value < 0);
  return (
    <>
      <div className={classes.bars}>
        {points.map((point) => {
          const key = `${point.name} · ${metric}: ${point.raw}`;
          const width = (Math.abs(point.value) / max) * (signed ? 50 : 100);
          const left = signed ? (point.value < 0 ? 50 - width : 50) : 0;
          return (
            <UnstyledButton key={key} className={classes.bar} aria-label={key} aria-pressed={selected === key} onClick={() => setSelected(key)}>
              <span className={classes.barLabel}>{point.name}</span>
              <span className={classes.barTrack}>
                <span className={classes.barFill} data-negative={point.value < 0 || undefined} style={{ left: `${left}%`, width: `${width}%` }} />
              </span>
              <span className={classes.barValue}>{point.raw}</span>
            </UnstyledButton>
          );
        })}
      </div>
      {selected && (
        <Group gap="xs" mt={8}>
          <Text size="xs" c="dimmed">{selected}</Text>
          <UnstyledButton onClick={() => onReference(selected)}>
            <Text size="xs" c="var(--astra-primary-text)" fw={500}>Reference selection</Text>
          </UnstyledButton>
        </Group>
      )}
    </>
  );
}

/** Home Assistant entities as 4-column tiles. */
export function HomeBody({ rows }: { rows: Row[] }) {
  return (
    <div className={classes.tiles}>
      {rows.map((row, index) => {
        const state = field(row, 'state') ?? '';
        const word = state.toLowerCase();
        const tone = /^(on|open|unlocked|playing|heat|cool|detected)$/.test(word) ? 'on'
          : /^(locked|ok|home|closed|clear|idle)$/.test(word) ? 'ok'
            : /^(off|unavailable|unknown|away|standby)$/.test(word) ? 'off' : undefined;
        const unit = field(row, 'unit', 'unit_of_measurement');
        return (
          <div key={index} className={classes.tileCard}>
            <div className={classes.tileName}>{field(row, 'name', 'friendly_name') ?? field(row, 'entity', 'entity_id')}</div>
            <div className={classes.tileState} data-tone={tone}>{state}{unit ? ` ${unit}` : ''}</div>
            <div className={classes.tileDetail}>{field(row, 'entity', 'entity_id') ?? ''}</div>
          </div>
        );
      })}
    </div>
  );
}

/** One block per question: raised options, `Other…`, and a free answer. */
export function DecisionBody({ rows, answers, onAnswer }: { rows: Row[]; answers: Record<number, string>; onAnswer: (index: number, value: string) => void }) {
  const [other, setOther] = useState<Record<number, boolean>>({});
  return (
    <>
      {rows.map((row, index) => {
        const options = (field(row, 'options') ?? '').split('|').map((v) => v.trim()).filter(Boolean);
        const custom = other[index] || !options.length || (answers[index] !== undefined && !options.includes(answers[index]!));
        return (
          <div key={index} className={classes.question}>
            <Text size="sm" c="var(--astra-text)" mb={8}>{field(row, 'question') ?? Object.values(row)[0]}</Text>
            <Group gap={6}>
              {options.map((option) => (
                <UnstyledButton
                  key={option}
                  className={classes.option}
                  data-selected={answers[index] === option || undefined}
                  aria-pressed={answers[index] === option}
                  onClick={() => {
                    setOther({ ...other, [index]: false });
                    onAnswer(index, option);
                  }}
                >
                  {option}
                </UnstyledButton>
              ))}
              {options.length > 0 && (
                <UnstyledButton className={classes.option} data-selected={(other[index] && !!answers[index]) || undefined} onClick={() => setOther({ ...other, [index]: true })}>
                  Other…
                </UnstyledButton>
              )}
            </Group>
            {custom && (
              <TextInput
                mt={8}
                size="xs"
                aria-label={`Answer ${index + 1}`}
                placeholder="Your answer"
                value={answers[index] ?? ''}
                onChange={(event) => onAnswer(index, event.currentTarget.value)}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

const PROVIDERS = new Set(['degoog', 'exa', 'firecrawl']);

/** Research sources: citation · title + domain · provider tag · stage. */
export function SourcesBody({ rows, selection }: { rows: Row[]; selection: Selection }) {
  return (
    <div className={classes.list} data-picking={selection.picked.length > 0 || undefined}>
      {rows.map((row, index) => {
        const url = field(row, 'url');
        const provider = (field(row, 'provider') ?? '').toLowerCase();
        const characters = field(row, 'characters');
        const stage = field(row, 'stage') ?? '';
        let stageText: ReactNode = stage;
        let tone: 'ok' | 'bad' | undefined;
        if (characters || field(row, 'content')) {
          stageText = `Read ${kilo(characters) || ''}`.trim();
          tone = 'ok';
        } else if (/wall|short|reject|fail/i.test(stage)) {
          tone = 'bad';
        } else if (stage === 'Discovered') {
          stageText = 'Found';
        }
        return (
          <div key={index} className={`${classes.row} ${classes.sourceRow}`} data-selected={selection.picked.includes(index) || undefined} data-source={index + 1}>
            <span className={classes.citeNum}>{index + 1}</span>
            <span className={classes.rowTitle}>
              {url ? <a className={classes.link} href={url} target="_blank" rel="noreferrer noopener">{rowTitle(row)}</a> : rowTitle(row)}
              <div className={classes.mono}>{hostOf(url)}</div>
            </span>
            {PROVIDERS.has(provider) ? <span className={classes.providerTag}>{provider}</span> : <span />}
            <span className={classes.stage} data-tone={tone}>{stageText}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The Review tab, prefilled with this pull request's repo, branches and title. */
function reviewLink(row: Row): string {
  const params = new URLSearchParams({ tab: 'review' });
  for (const [key, names] of [['repo', ['repo', 'repository']], ['base', ['base']], ['head', ['head', 'branch']], ['title', ['title']]] as const) {
    const value = field(row, ...names);
    if (value) params.set(key, value);
  }
  return `/deliverables?${params.toString()}`;
}

/** Pull requests: PR tile · title · `head → base` · diffstat · summary points · Review changes. */
export function ReviewBody({ rows }: { rows: Row[] }) {
  return (
    <div className={classes.list}>
      {rows.map((row, index) => {
        const additions = num(field(row, 'additions'));
        const deletions = num(field(row, 'deletions'));
        const files = num(field(row, 'files'));
        const points = (field(row, 'summary', 'decision', 'detail') ?? '').split('|').map((p) => p.trim()).filter(Boolean);
        const url = safeUrl(field(row, 'url', 'html_url') ?? '');
        return (
          <div key={index} className={classes.reviewRow}>
            <span className={classes.tile}><IconGitPullRequest size={15} stroke={1.8} /></span>
            <div style={{ minWidth: 0 }}>
              <div className={classes.title}>{rowTitle(row)}</div>
              <div className={classes.mono}>
                {field(row, 'repo', 'repository') && <>{field(row, 'repo', 'repository')} · </>}
                {field(row, 'head', 'branch') ?? '?'} → {field(row, 'base') ?? '?'}
              </div>
              {(additions !== null || deletions !== null) && (
                <div className={classes.diffstat}>
                  {additions !== null && <span className={classes.added}>+{additions}</span>}
                  {deletions !== null && <span className={classes.removed}>−{deletions}</span>}
                </div>
              )}
              {points.length > 0 && (
                <ul className={classes.points}>
                  {points.map((point) => <li key={point}>{point}</li>)}
                </ul>
              )}
            </div>
            <div className={classes.reviewActions}>
              <Button size="xs" component={Link} to={reviewLink(row)}>Review changes</Button>
              {files !== null && <span className={classes.mono}>{files} file{files === 1 ? '' : 's'}</span>}
              {url && <a className={`${classes.link} ${classes.mono}`} href={url.href} target="_blank" rel="noreferrer noopener">Open PR ↗</a>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

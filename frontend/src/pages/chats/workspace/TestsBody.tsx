import { Stack, Text } from '@mantine/core';
import type { Row } from './cards';
import { field } from './rowFields';
import classes from './RichCard.module.css';

function color(result: string) {
  if (result === 'passed') return 'var(--astra-ok)';
  if (['failed', 'error', 'errors'].includes(result)) return 'var(--astra-danger)';
  return 'var(--astra-text-dim)';
}

export function TestsBody({ rows }: { rows: Row[] }) {
  const groups = new Map<string, { label: string; metrics: { result: string; count: string }[] }>();
  const exits = new Set<string>();
  for (const row of rows) {
    const run = field(row, 'run');
    const suite = field(row, 'suite');
    const exit = field(row, 'exit');
    if (exit) exits.add(exit);
    const result = field(row, 'result')?.toLowerCase();
    const count = field(row, 'count');
    if (!result || !count || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))) {
      return <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(rows, null, 2)}</pre>;
    }
    const key = JSON.stringify([run, suite]);
    const label = [run && `Run ${run}`, suite].filter(Boolean).join(' · ');
    const group = groups.get(key) ?? { label, metrics: [] };
    group.metrics.push({ result, count });
    groups.set(key, group);
  }
  return (
    <Stack gap="sm">
      {exits.size > 0 && (
        <Text size="xs" ff="monospace" c={exits.size === 1 && !exits.has('0') && !exits.has('unknown') ? 'var(--astra-danger)' : 'dimmed'}>
          Command exit: {Array.from(exits).join(', ')}
        </Text>
      )}
      {Array.from(groups, ([key, { label, metrics }]) => (
        <section key={key} aria-label={label || 'Tests'}>
          {label && <Text size="xs" c="dimmed" mb={4}>{label}</Text>}
          <div className={classes.metrics} style={{ flexWrap: 'wrap', rowGap: 8 }}>
            {metrics.map(({ result, count }, i) => (
              <div key={i}>
                <div className={classes.metricValue} style={{ color: color(result) }}>{count}</div>
                <div className={classes.metricLabel}>{result}</div>
              </div>
            ))}
          </div>
          <div className={classes.testBar} role="img" aria-label={metrics.map(m => `${m.count} ${m.result}`).join(', ')}>
            {metrics.map(({ result, count }, i) => Number(count) > 0 && (
              <span key={i} style={{ flex: Number(count), background: color(result) }} />
            ))}
          </div>
        </section>
      ))}
    </Stack>
  );
}

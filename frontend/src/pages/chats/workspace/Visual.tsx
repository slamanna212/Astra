import { Button, Group, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import type { Row } from './cards';

type Props = { kind: string; rows: Row[]; onReference: (text: string) => void };
const number = (value?: string) => (value?.trim() && Number.isFinite(Number(value)) ? Number(value) : null);

export function Visual({ kind, rows, onReference }: Props) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [weights, setWeights] = useState<Record<number, number>>({});
  const [label, ...keys] = Object.keys(rows[0] ?? {});
  if (!label || !keys.length) return null;
  const active = keys.filter((k) => !hidden.includes(k));
  const toggle = (k: string) => {
    setSelected('');
    setHidden(hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k]);
  };
  return (
    <Stack gap="xs">
      {kind !== 'diagram' && (
        <Group gap={4}>
          {keys.map((k) => (
            <Button
              key={k}
              size="compact-xs"
              variant={hidden.includes(k) ? 'default' : 'light'}
              aria-pressed={!hidden.includes(k)}
              onClick={() => toggle(k)}
            >
              {k}
            </Button>
          ))}
        </Group>
      )}
      <div style={{ maxHeight: '38vh', overflow: 'auto' }}>
        {kind === 'diagram' &&
          rows.map((r, i) => (
            <Group key={i} my={6} gap="xs">
              {[r.From ?? r[label], r.To ?? r[keys[0]!]].map((n, j) => (
                <Group gap={6} key={j}>
                  {!!j && '→'}
                  <Button
                    size="compact-sm"
                    variant={selected === n ? 'filled' : 'light'}
                    onClick={() => setSelected(n ?? '')}
                  >
                    {n}
                  </Button>
                </Group>
              ))}
            </Group>
          ))}
        {kind === 'comparison' && (
          <>
            <Text size="xs">
              Weight numeric criteria (0–5). Scores require numeric values in every included row.
            </Text>
            {rows.map((r, i) => (
              <label key={i} style={{ display: 'block' }}>
                {r[label]}{' '}
                <input
                  type="range"
                  min="0"
                  max="5"
                  value={weights[i] ?? 1}
                  onChange={(e) => setWeights({ ...weights, [i]: +e.currentTarget.value })}
                />{' '}
                {weights[i] ?? 1}
              </label>
            ))}
            {active.map((k) => {
              const values = rows.map((r, i) => ({ w: weights[i] ?? 1, n: number(r[k]) })).filter((x) => x.w);
              const score =
                values.length && values.every((x) => x.n !== null)
                  ? (
                      values.reduce((s, x) => s + x.w * x.n!, 0) / values.reduce((s, x) => s + x.w, 0)
                    ).toFixed(2)
                  : '—';
              return (
                <Text key={k}>
                  {k}: {score}
                </Text>
              );
            })}
          </>
        )}
      </div>
      {selected && (
        <Group>
          <Text size="xs">{selected}</Text>
          <Button size="compact-xs" onClick={() => onReference(selected)}>
            Reference selection
          </Button>
        </Group>
      )}
    </Stack>
  );
}

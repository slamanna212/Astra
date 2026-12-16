import { Button, Group, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import type { Row } from './cards';

type Props = { rows: Row[]; onReference: (text: string) => void };

export function Visual({ rows, onReference }: Props) {
  const [selected, setSelected] = useState('');
  const [label, ...keys] = Object.keys(rows[0] ?? {});
  if (!label || !keys.length) return null;
  return (
    <Stack gap="xs">
      <div style={{ maxHeight: '38vh', overflow: 'auto' }}>
        {rows.map((r, i) => (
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

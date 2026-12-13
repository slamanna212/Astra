import { Badge, Group, Stack } from '@mantine/core';
import type { ReactNode } from 'react';
import classes from './ui.module.css';

/** Mono eyebrow label + optional count, then content. No Paper around it (DESIGN.md §5). */
export function Section({
  label,
  count,
  note,
  right,
  children,
  gap = 8,
}: {
  label: ReactNode;
  count?: number | null;
  /** Small dimmed note after the count, e.g. "last 100". */
  note?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  gap?: number | string;
}) {
  return (
    <Stack component="section" gap={gap} aria-label={typeof label === 'string' ? label : undefined}>
      <Group justify="space-between" gap="xs" wrap="nowrap" mih={20}>
        <Group gap={8} wrap="nowrap">
          <span className="astraLabel">{label}</span>
          {count != null && (
            <Badge color="graphite" variant="light" size="xs" className={classes.sectionCount}>{count}</Badge>
          )}
          {note && <span className="astraLabel" style={{ textTransform: 'none', letterSpacing: 0 }}>{note}</span>}
        </Group>
        {right}
      </Group>
      {children}
    </Stack>
  );
}

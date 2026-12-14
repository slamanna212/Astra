import { Accordion, ActionIcon, CopyButton, Group, Pill, SimpleGrid, Stack, Text, Tooltip } from '@mantine/core';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import type { CSSProperties, ReactNode } from 'react';
import classes from './ui.module.css';

/** Icon in a 40px raised circle + one sentence + optional action (DESIGN.md §5). */
export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Stack align="center" gap={8} py="xl" px="md" ta="center">
      <span className={classes.emptyIcon} aria-hidden>{icon}</span>
      {title && <Text size="sm" fw={600} c="var(--astra-text)">{title}</Text>}
      {children && <Text size="xs" c="dimmed" maw={360}>{children}</Text>}
      {action}
    </Stack>
  );
}

export interface KeyValueItem {
  label: ReactNode;
  value: ReactNode;
  /** Mono value (paths, ids). */
  mono?: boolean;
  /** Span both columns. */
  wide?: boolean;
}

/** Label/value pairs in a 1→2 column grid (DESIGN.md §5). */
export function KeyValue({ items, cols = 2 }: { items: KeyValueItem[]; cols?: number }) {
  return (
    <SimpleGrid cols={{ base: 1, sm: cols }} spacing="md" verticalSpacing="sm">
      {items.map((item, index) => (
        <div key={index} style={item.wide ? { gridColumn: '1 / -1' } : undefined}>
          <div className={classes.kvLabel}>{item.label}</div>
          <div className={classes.kvValue} style={item.mono ? { fontFamily: 'var(--astra-font-mono)', fontSize: 13 } : undefined}>
            {item.value}
          </div>
        </div>
      ))}
    </SimpleGrid>
  );
}

export interface InventoryGroup {
  key: string;
  title: ReactNode;
  names: string[] | null;
  empty?: string;
}

/** Collapsible name lists as Pills, replacing raw `<details>` + comma-joined strings (DESIGN.md §5). */
export function Inventory({ groups }: { groups: InventoryGroup[] }) {
  return (
    <Accordion variant="default" chevronPosition="right" multiple className={classes.inventory}>
      {groups.map((group) => (
        <Accordion.Item key={group.key} value={group.key}>
          <Accordion.Control>
            <Group gap={8}>
              <Text size="sm">{group.title}</Text>
              <Text size="xs" c="dimmed" ff="monospace">{group.names?.length ?? 'unknown'}</Text>
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            {group.names?.length ? (
              <Group gap={6}>
                {group.names.map((name) => <Pill key={name} size="sm" className={classes.pill}>{name}</Pill>)}
              </Group>
            ) : (
              <Text size="xs" c="dimmed">{group.empty ?? 'None recorded'}</Text>
            )}
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  );
}

/** A decision-driving number: eyebrow + 22/600 tabular value (DESIGN.md §5). */
export function Metric({ label, value, color, suffix }: { label: ReactNode; value: ReactNode; color?: string; suffix?: ReactNode }) {
  return (
    <Stack gap={2}>
      <span className="astraLabel">{label}</span>
      <Group gap={6} align="baseline">
        <span className={classes.metricValue} style={color ? ({ '--metric-color': color } as CSSProperties) : undefined}>{value}</span>
        {suffix && <Text span size="xs" c="dimmed">{suffix}</Text>}
      </Group>
    </Stack>
  );
}

/** A raw id: mono, truncated to 8 characters, copyable. Never a headline (DESIGN.md §4). */
export function ShortId({ id, length = 8, label = 'id' }: { id: string; length?: number; label?: string }) {
  return (
    <Group gap={2} wrap="nowrap" component="span" style={{ display: 'inline-flex' }}>
      <Text span ff="monospace" size="xs" c="dimmed" title={id}>{id.slice(0, length)}</Text>
      <CopyButton value={id} timeout={1500}>
        {({ copied, copy }) => (
          <Tooltip label={copied ? 'Copied' : `Copy ${label}`} withArrow>
            <ActionIcon variant="subtle" color="gray" size={18} onClick={copy} aria-label={`Copy ${label}`}>
              {copied ? <IconCheck size={11} /> : <IconCopy size={11} />}
            </ActionIcon>
          </Tooltip>
        )}
      </CopyButton>
    </Group>
  );
}

/** A plain surface block for grouped non-row content (no border). */
export function Surface({ children, p = 'md', style }: { children: ReactNode; p?: string | number; style?: CSSProperties }) {
  return <div className={classes.surface} style={{ padding: typeof p === 'number' ? p : `var(--mantine-spacing-${p})`, ...style }}>{children}</div>;
}

import { Alert, type AlertProps } from '@mantine/core';
import type { ReactNode } from 'react';
import { STATUS, statusKey, type StatusKey } from '../../lib/status';
import { StatusIcon } from './StatusIcon';

/**
 * Something the user must act on or understand (DESIGN.md §5). Coloured from the status map:
 * `waiting` (sand) for attention, `failed` (red) for errors, `running` (teal) for info.
 * Not for empty states.
 */
export function Notice({
  status = 'waiting',
  title,
  children,
  action,
  ...props
}: {
  status?: StatusKey | string;
  title?: ReactNode;
  children?: ReactNode;
  /** Trailing action (e.g. Retry), rendered to the right of the text. */
  action?: ReactNode;
} & Omit<AlertProps, 'color' | 'title' | 'children'>) {
  const key = statusKey(status);
  return (
    <Alert
      variant="light"
      radius="md"
      color={STATUS[key].color}
      icon={<StatusIcon status={key === 'running' ? 'queued' : key} label="" />}
      title={title}
      role={key === 'failed' ? 'alert' : 'status'}
      data-status={key}
      styles={{ icon: { marginTop: 3 }, message: { color: 'var(--astra-text-body)' } }}
      {...props}
    >
      {action ? (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>{children}</div>
          {action}
        </div>
      ) : children}
    </Alert>
  );
}

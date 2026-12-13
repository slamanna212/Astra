import { Badge, type BadgeProps } from '@mantine/core';
import { STATUS, statusKey, type StatusKey } from '../../lib/status';

/** A status pill coloured from the status map (DESIGN.md §3.2). Label defaults to the map's label. */
export function StatusBadge({
  status,
  children,
  variant = 'dot',
  ...props
}: { status: StatusKey | string; children?: React.ReactNode } & Omit<BadgeProps, 'color'>) {
  const key = statusKey(status);
  return (
    <Badge color={STATUS[key].color} variant={variant} data-status={key} {...props}>
      {children ?? STATUS[key].label}
    </Badge>
  );
}

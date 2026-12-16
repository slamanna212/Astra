import { Badge, type BadgeProps } from '@mantine/core';
import { sourceColor } from '../lib/sources';

export function SourceBadge({ source, ...props }: { source: string | null } & Omit<BadgeProps, 'color'>) {
  return (
    <Badge
      variant="light"
      size="xs"
      radius="xs"
      color={sourceColor(source)}
      styles={{ root: { fontFamily: 'var(--astra-font-mono)', fontSize: 10, height: 16, paddingInline: 5 } }}
      {...props}
    >
      {source || 'unknown'}
    </Badge>
  );
}

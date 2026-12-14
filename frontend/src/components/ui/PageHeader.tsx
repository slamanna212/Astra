import { Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import classes from './ui.module.css';

/**
 * Page title + one-line description + optional secondary controls (DESIGN.md §5).
 * Never put a primary button here: that's the header context action.
 * Sticky; shows a bottom divider once the scroll container moves.
 */
export function PageHeader({
  title,
  description,
  children,
  below,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** Right-side secondary controls (segmented filter, refresh). */
  children?: ReactNode;
  /** Content under the title row that stays sticky with it (e.g. Tabs.List). */
  below?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const node = ref.current;
    let parent = node?.parentElement ?? null;
    while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
    if (!parent) return;
    const scroller = parent;
    const onScroll = () => setScrolled(scroller.scrollTop > 0);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);
  return (
    <div ref={ref} className={classes.pageHeader} data-scrolled={scrolled || undefined}>
      <Group justify="space-between" align="flex-start" gap="md" wrap="wrap">
        {/* On phone the app header already names the page (DESIGN.md §2.2), so the title row hides. */}
        <Stack gap={2} miw={0} style={{ flex: '1 1 260px' }} className={classes.pageTitle}>
          <Title order={2}>{title}</Title>
          {description && <Text size="sm" c="dimmed">{description}</Text>}
        </Stack>
        {children && <Group gap="xs" wrap="wrap">{children}</Group>}
      </Group>
      {below}
    </div>
  );
}

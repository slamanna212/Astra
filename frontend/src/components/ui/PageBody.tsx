import { Box, Stack } from '@mantine/core';
import type { ReactNode } from 'react';

/**
 * The page column (DESIGN.md §8): maw 1000 centred, padding xl on desktop / md on phone.
 * The app shell's content panel is the scroller; a PageHeader placed first sticks to its top.
 */
export function PageBody({ children, maw = 1000, gap = 'lg' }: { children: ReactNode; maw?: number; gap?: string | number }) {
  return (
    <Box px={{ base: 'md', sm: 'xl' }} pb="xl" maw={maw} mx="auto" w="100%">
      <Stack gap={gap}>{children}</Stack>
    </Box>
  );
}

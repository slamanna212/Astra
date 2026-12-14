import { useQueryClient } from '@tanstack/react-query';
import { TextInput } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Outlet, useParams } from 'react-router';
import { cronEventsUrl } from '../../api/cron';
import { queryKeys } from '../../api/queryKeys';
import { CronList } from './CronList';
import { SplitPage } from '../../components/ui';

/**
 * Scheduled tasks: master-detail layout, live-updated via `/api/cron/events` SSE (BUILD-SPEC
 * §5.4 "live updates pushed from the server, not polled"). The stream only ever carries a
 * change signal (`jobs-changed`) — the payload itself is refetched through TanStack Query so a
 * single source of truth (the query cache) backs both the list and detail panes.
 */
export default function CronPage() {
  const { jobId } = useParams();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');

  useEffect(() => {
    const source = new EventSource(cronEventsUrl());
    source.addEventListener('jobs-changed', () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.cron.all });
    });
    return () => source.close();
  }, [queryClient]);

  return (
    <SplitPage
      title="Scheduled tasks"
      description="Jobs the agent runs on a schedule, and where their output goes."
      listLabel="Scheduled tasks"
      hasSelection={!!jobId}
      search={
        <TextInput
          placeholder="Search tasks…"
          aria-label="Search tasks"
          leftSection={<IconSearch size={14} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
        />
      }
      list={<CronList selectedId={jobId} search={search} />}
    >
      <Outlet />
    </SplitPage>
  );
}

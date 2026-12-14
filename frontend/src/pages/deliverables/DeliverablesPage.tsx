import { useCallback, useState } from 'react';
import { Tabs, UnstyledButton } from '@mantine/core';
import { useSearchParams } from 'react-router';
import { PageBody, PageHeader } from '../../components/ui';
import { currentProfile } from '../../lib/profileScope';
import { ArtifactsTab } from './ArtifactsTab';
import { ReviewTab } from './ReviewTab';
import classes from './Deliverables.module.css';

/** Review is the default bot's only: it opens pull requests through Voyager. */
const canReview = currentProfile === 'default';

export default function DeliverablesPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'review' && canReview ? 'review' : 'artifacts';
  const [pending, setPending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const onPending = useCallback((value: boolean) => setPending(value), []);
  const choose = (value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === 'review') next.set('tab', 'review');
    else next.delete('tab');
    setParams(next, { replace: true });
  };
  return (
    <PageBody maw={1200}>
      <Tabs value={tab} onChange={choose} keepMounted classNames={{ list: classes.tabs }}>
        <PageHeader
          title="Artifacts & review"
          below={
            canReview ? (
              <Tabs.List>
                <Tabs.Tab value="artifacts">Artifacts</Tabs.Tab>
                <Tabs.Tab value="review" rightSection={pending ? <span className={classes.pendingDot} aria-label="Review open" /> : undefined}>
                  Reviews
                </Tabs.Tab>
                {tab === 'review' && (
                  <UnstyledButton className={classes.historyTab} onClick={() => setHistoryOpen(true)}>History</UnstyledButton>
                )}
              </Tabs.List>
            ) : undefined
          }
        />
        <Tabs.Panel value="artifacts" pt="md"><ArtifactsTab active={tab === 'artifacts'} /></Tabs.Panel>
        {canReview && <Tabs.Panel value="review" pt="md"><ReviewTab active={tab === 'review'} onPending={onPending} historyOpen={historyOpen} setHistoryOpen={setHistoryOpen} /></Tabs.Panel>}
      </Tabs>
    </PageBody>
  );
}

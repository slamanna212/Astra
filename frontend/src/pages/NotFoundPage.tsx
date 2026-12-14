import { Button } from '@mantine/core';
import { IconCompass } from '@tabler/icons-react';
import { Link } from 'react-router';
import { EmptyState, PageBody } from '../components/ui';

export default function NotFoundPage() {
  return (
    <PageBody maw={720}>
      <EmptyState
        icon={<IconCompass size={18} />}
        title="Page not found"
        action={<Button component={Link} to="/chats" variant="light" size="xs">Go to chats</Button>}
      >
        There's nothing at this address.
      </EmptyState>
    </PageBody>
  );
}

import { IconClock } from '@tabler/icons-react';
import { EmptyState } from '../../components/ui';

export default function CronIndex() {
  return (
    <EmptyState icon={<IconClock size={18} />} title="No task selected">
      Pick a scheduled task to see its schedule, delivery and past outputs.
    </EmptyState>
  );
}

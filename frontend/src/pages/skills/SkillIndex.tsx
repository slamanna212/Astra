import { IconSparkles } from '@tabler/icons-react';
import { EmptyState } from '../../components/ui';

export default function SkillIndex() {
  return (
    <EmptyState icon={<IconSparkles size={18} />} title="No skill selected">
      Pick a skill to read, edit or turn it off.
    </EmptyState>
  );
}

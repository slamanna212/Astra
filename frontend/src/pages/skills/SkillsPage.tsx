import { TextInput } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { useState } from 'react';
import { Outlet, useParams } from 'react-router';
import { SplitPage } from '../../components/ui';
import { SkillList } from './SkillList';

export default function SkillsPage() {
  const { category, name } = useParams();
  const [search, setSearch] = useState('');
  return (
    <SplitPage
      title="Skills"
      description="Instructions the agent can load when a task calls for them."
      listLabel="Skills"
      hasSelection={!!name}
      search={
        <TextInput
          placeholder="Search skills…"
          aria-label="Search skills"
          leftSection={<IconSearch size={14} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
        />
      }
      list={<SkillList selectedCategory={category ?? null} selectedName={name ?? null} search={search} />}
    >
      <Outlet />
    </SplitPage>
  );
}

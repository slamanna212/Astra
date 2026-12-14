import { Button, Group, Modal, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ListGroup, ListRow, Section, StatusBadge } from '../../components/ui';
import { listSkills, saveSkill } from '../../api/skills';
import { queryKeys } from '../../api/queryKeys';
import { useContextAction } from '../../layout/contextAction';
import type { SkillSummary } from '../../api/types';
import classes from './SkillList.module.css';

function SkillRow({ skill, active }: { skill: SkillSummary; active: boolean }) {
  // API routes address the on-disk directory, while frontmatter `name` is only a
  // display label and is allowed to differ from that directory.
  const pathName = skill.path.split('/').filter(Boolean).at(-1) ?? skill.name;
  const to = skill.category
    ? `/skills/${encodeURIComponent(skill.category)}/${encodeURIComponent(pathName)}`
    : `/skills/${encodeURIComponent(pathName)}`;
  return (
    <ListRow
      to={to}
      selected={active}
      dimmed={!skill.enabled}
      title={skill.name}
      meta={<span className={classes.desc}>{skill.description || 'No description'}</span>}
      trailing={skill.enabled ? undefined : <StatusBadge status="cancelled">Off</StatusBadge>}
    />
  );
}

export function SkillList({
  selectedCategory,
  selectedName,
  search,
}: {
  selectedCategory: string | null;
  selectedName: string | null;
  search: string;
}) {
  const [creating, setCreating] = useState(false);
  useContextAction({
    label: 'New skill',
    icon: IconPlus,
    onClick: () => setCreating(true),
    phone: { label: 'New skill', icon: IconPlus, onClick: () => setCreating(true) },
  });
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newContent, setNewContent] = useState('---\ndescription: Describe when this skill should be used.\n---\n\n# Instructions\n\n');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.skills.list(),
    queryFn: ({ signal }) => listSkills(signal),
  });
  const create = useMutation({
    mutationFn: () => saveSkill(newCategory.trim() || null, newName, newContent),
    onSuccess: () => {
      const name = newName.trim().toLowerCase().replaceAll(' ', '-');
      const category = newCategory.trim().toLowerCase().replaceAll(' ', '-');
      setCreating(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.skills.all });
      notifications.show({ color: 'green', message: `Created ${name}` });
      void navigate(category ? `/skills/${encodeURIComponent(category)}/${encodeURIComponent(name)}` : `/skills/${encodeURIComponent(name)}`);
    },
    onError: (error) => notifications.show({ color: 'red', title: 'Could not create skill', message: error.message }),
  });

  const filtered = useMemo(() => {
    const items = query.data?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q) || (s.category ?? '').toLowerCase().includes(q),
    );
  }, [query.data, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, SkillSummary[]>();
    for (const skill of filtered) {
      const key = skill.category ?? 'Uncategorized';
      const list = map.get(key) ?? [];
      list.push(skill);
      map.set(key, list);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filtered]);

  return (
    <>
      {query.isLoading && <Text size="sm" c="dimmed">Loading…</Text>}
      {query.isError && <Text size="sm" c="var(--astra-danger)">{query.error.message}</Text>}
      {grouped.map(([category, skills]) => (
        <Section key={category} label={category} count={skills.length}>
          <ListGroup label={category}>
            {skills.map((skill) => (
              <SkillRow
                key={`${skill.category ?? ''}/${skill.name}`}
                skill={skill}
                active={(skill.path.split('/').filter(Boolean).at(-1) ?? skill.name) === selectedName && (skill.category ?? null) === selectedCategory}
              />
            ))}
          </ListGroup>
        </Section>
      ))}
      {query.data && filtered.length === 0 && (
        <Text c="dimmed" size="sm">{search ? `No skills match “${search}”.` : 'No skills yet.'}</Text>
      )}
      <Modal opened={creating} onClose={() => setCreating(false)} title="Create skill" size="lg">
        <Stack>
          <TextInput required label="Name" description="Spaces are normalized to hyphens" value={newName} onChange={(e) => setNewName(e.currentTarget.value)} />
          <TextInput label="Category" description="Optional; spaces are normalized to hyphens" value={newCategory} onChange={(e) => setNewCategory(e.currentTarget.value)} />
          <Textarea required label="SKILL.md" minRows={16} autosize value={newContent} onChange={(e) => setNewContent(e.currentTarget.value)} classNames={{ input: classes.editor }} />
          <Group justify="flex-end"><Button variant="subtle" color="gray" onClick={() => setCreating(false)}>Cancel</Button><Button disabled={!newName.trim() || !newContent.trim()} loading={create.isPending} onClick={() => create.mutate()}>Create skill</Button></Group>
        </Stack>
      </Modal>
    </>
  );
}

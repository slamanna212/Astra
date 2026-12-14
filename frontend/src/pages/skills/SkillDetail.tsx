import { ActionIcon, Button, Group, Loader, Menu, Pill, Stack, Switch, Tabs, Text, Textarea } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconDotsVertical, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { deleteSkill, getSkill, saveSkill, setSkillEnabled } from '../../api/skills';
import { queryKeys } from '../../api/queryKeys';
import { Markdown } from '../../components/Markdown';
import { Notice, StatusBadge } from '../../components/ui';
import classes from './SkillDetail.module.css';
import { SkillFiles } from './SkillFiles';

export default function SkillDetail() {
  const { category, name } = useParams();
  const selectedCategory = category ?? null;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const skillKey = `${selectedCategory ?? ''}/${name ?? ''}`;
  const [draftState, setDraftState] = useState<{ key: string; content: string } | null>(null);
  const query = useQuery({
    queryKey: queryKeys.skills.detail(selectedCategory, name ?? ''),
    queryFn: ({ signal }) => getSkill(selectedCategory, name ?? '', signal),
    enabled: Boolean(name),
  });
  const draft = draftState?.key === skillKey ? draftState.content : null;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.skills.all });
  const save = useMutation({
    mutationFn: (content: string) => saveSkill(selectedCategory, name ?? '', content),
    onSuccess: () => { setDraftState(null); refresh(); notifications.show({ color: 'green', message: 'Skill saved' }); },
    onError: (error) => notifications.show({ color: 'red', title: 'Could not save skill', message: error.message }),
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => setSkillEnabled(selectedCategory, name ?? '', enabled),
    onSuccess: refresh,
    onError: (error) => notifications.show({ color: 'red', title: 'Could not change skill state', message: error.message }),
  });
  const remove = useMutation({
    mutationFn: () => deleteSkill(selectedCategory, name ?? ''),
    onSuccess: () => { refresh(); notifications.show({ color: 'green', message: 'Skill deleted' }); void navigate('/skills'); },
    onError: (error) => notifications.show({ color: 'red', title: 'Could not delete skill', message: error.message }),
  });

  if (query.isPending) return <div className={classes.root}><Text size="sm" c="dimmed">Loading…</Text></div>;
  if (query.isError) {
    return (
      <div className={classes.root}>
        <Notice status="failed" title="Failed to load skill">{query.error.message}</Notice>
      </div>
    );
  }
  const skill = query.data;
  if (!skill) return null;

  return (
    <Stack className={classes.root} gap="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div className={classes.title}>
          <h2 className={classes.name}>{skill.name}</h2>
          {skill.description && <Text size="sm" c="var(--astra-text-body)">{skill.description}</Text>}
          <Group gap={8} wrap="wrap">
            <StatusBadge status={skill.enabled ? 'completed' : 'cancelled'}>{skill.enabled ? 'Enabled' : 'Off'}</StatusBadge>
            {skill.category && <span className={classes.meta}>{skill.category}</span>}
            {skill.tags.map((tag) => (
              <Pill key={tag} size="sm" className={classes.pill}>{tag}</Pill>
            ))}
          </Group>
        </div>
        <Group gap="sm" wrap="nowrap">
          <Switch
            label="Enabled"
            checked={skill.enabled}
            disabled={toggle.isPending}
            onChange={(event) => toggle.mutate(event.currentTarget.checked)}
          />
          <Menu position="bottom-end" shadow="md" width={190}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label="More skill actions">
                <IconDotsVertical size={17} stroke={1.7} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                color="red"
                leftSection={remove.isPending ? <Loader size={14} /> : <IconTrash size={15} />}
                onClick={() => { if (window.confirm(`Delete skill “${skill.name}” and its directory?`)) remove.mutate(); }}
              >
                Delete skill
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>

      <Tabs defaultValue="preview" classNames={{ list: classes.tabs }}>
        <Tabs.List>
          <Tabs.Tab value="preview">Preview</Tabs.Tab>
          <Tabs.Tab value="edit">Edit SKILL.md</Tabs.Tab>
          <Tabs.Tab value="files">Files ({skill.files.length})</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="preview" pt="md">
          <div className={classes.content}><Markdown>{draft ?? skill.content}</Markdown></div>
        </Tabs.Panel>
        <Tabs.Panel value="edit" pt="md">
          <Textarea minRows={20} autosize value={draft ?? skill.content} onChange={(event) => setDraftState({ key: skillKey, content: event.currentTarget.value })} aria-label="SKILL.md" classNames={{ input: classes.editor }} />
          <Group justify="flex-end" mt="sm">
            <Button variant="subtle" color="gray" disabled={draft === null} onClick={() => setDraftState(null)}>Discard</Button>
            <Button disabled={draft === null || !draft.trim()} loading={save.isPending} onClick={() => save.mutate(draft ?? skill.content)}>Save SKILL.md</Button>
          </Group>
        </Tabs.Panel>
        <Tabs.Panel value="files" pt="md">
          <SkillFiles category={selectedCategory} name={name ?? ''} files={skill.files} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

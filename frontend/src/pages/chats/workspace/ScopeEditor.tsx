import { useState } from 'react';
import { Button, Group, Select, SimpleGrid, Stack, Textarea, TextInput } from '@mantine/core';
import type { ConnectedTask } from '../../../api/connected';
import { Notice, Section, Surface } from '../../../components/ui';
import type { Save } from './TaskDrawer';
import { itemStatus } from './taskStatus';

const statuses = ['open', 'in progress', 'blocked', 'done'].map(Status => ({ value: Status, label: itemStatus({ Status }).label }));
const fields = { Detail: 'Detail', Diff: 'Changes', Tests: 'Tests', Blockers: 'Blockers', External: 'Outside the repository' };
type Row = Record<string, string>;

export function ScopeEditor({ task, row, save }: { task: ConnectedTask; row?: Row; save: Save }) {
  const [mode, setMode] = useState<'add' | 'edit' | null>(null);
  const [values, setValues] = useState<Row>({});
  const editing = mode === 'edit';
  const original = editing ? row : undefined;
  const changes = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()] as const)
    .filter(([k, v]) => v !== (original?.[k] ?? '')));
  const input = (key: string) => ({
    value: values[key] ?? original?.[key] ?? '',
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues({ ...values, [key]: event.currentTarget.value }),
  });
  const invalid = changes.SHA && !/^[a-f0-9]{40}$/i.test(changes.SHA);
  const close = () => { setMode(null); setValues({}); };
  if (!mode) return (
    <Group justify="flex-end" gap="xs" mt={task.items.length ? -12 : 0}>
      {row && <Button size="xs" variant="light" onClick={() => setMode('edit')}>Edit item</Button>}
      <Button size="xs" variant="subtle" disabled={task.items.length >= 60} onClick={() => setMode('add')}>Add item</Button>
    </Group>
  );
  return (
    <Section label={editing ? 'Edit scope & evidence' : 'Add scope item'}>
      <Surface>
        <Stack gap="sm">
          <Textarea label="Scope item" autosize maxLength={4000} {...input('Item')} />
          {editing && <>
            <Select label="Item status" data={statuses} value={values.Status ?? row?.Status ?? 'open'} allowDeselect={false}
              onChange={Status => Status && setValues({ ...values, Status })} />
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
              <TextInput label="Pull request" maxLength={1000} {...input('PR')} />
              <TextInput label="Commit SHA" error={invalid ? 'Enter all 40 hexadecimal characters.' : null} {...input('SHA')} />
            </SimpleGrid>
            {('PR' in changes || 'SHA' in changes) && <Notice>Changing the PR or commit resets previous test and change evidence.</Notice>}
            {Object.entries(fields).map(([key, label]) => (
              <Textarea key={key} label={label} autosize maxLength={key === 'Detail' ? 4000 : 1000} {...input(key)} />
            ))}
          </>}
          <Group justify="flex-end">
            <Button size="xs" variant="subtle" color="gray" disabled={save.isPending} onClick={close}>Cancel</Button>
            <Button size="xs" variant="light" loading={save.isPending}
              disabled={!!invalid || !input('Item').value.trim() || !Object.keys(changes).length}
              onClick={() => save.mutate({ id: task.id, ...(original ? { edit_item: { ItemId: original.ItemId!, ...changes } }
                : { add_item: changes.Item }) }, { onSuccess: close })}>Save item</Button>
          </Group>
        </Stack>
      </Surface>
    </Section>
  );
}

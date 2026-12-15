import { useState } from 'react';
import { Button, Group, Skeleton, Stack, Text } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { getChatOptions, type ChatModelOption } from '../../../api/chat';
import { connectedKey, saveConnected, type ConnectedTask } from '../../../api/connected';
import { queryKeys } from '../../../api/queryKeys';
import { createSession } from '../../../api/sessions';
import { saveComposerDraft } from '../../../lib/composerDrafts';
import { Notice, Section, Surface } from '../../../components/ui';
import { ModelPickerModal } from '../ComposerPickers';
import { groupModels } from '../groupModels';

export function TaskHandoff({ task, session }: { task: ConnectedTask; session: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [picker, setPicker] = useState(false);
  const [model, setModel] = useState<ChatModelOption | null>(null);
  const [created, setCreated] = useState<string>();
  const options = useQuery({ queryKey: ['chat-options', session], queryFn: ({ signal }) => getChatOptions(session, signal) });
  const open = useMutation({
    mutationFn: async (choice: ChatModelOption) => {
      const id = created ?? (await createSession({ title: task.title, model: choice.name })).id;
      setCreated(id);
      await saveConnected({ id: task.id, session: id });
      saveComposerDraft(id, `Continue task ${task.id}\nResume from the saved checkpoint. Verify outstanding work before continuing.`);
      return id;
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.sessions.all });
      void client.invalidateQueries({ queryKey: connectedKey });
    },
  });
  return (
    <Section label="Handoff preview">
      <Surface>
        <Stack gap="sm">
          <Text size="sm" mah={280} style={{ whiteSpace: 'pre-wrap', overflowY: 'auto' }}>{task.handoff}</Text>
          <Text size="xs" c="dimmed">Choose a model for a fresh linked chat. You can edit the continuation before sending. The transcript stays here.</Text>
          {options.isPending ? <Skeleton height={32} /> : !options.data?.models?.length ? (
            <Notice action={<Button size="xs" variant="subtle" onClick={() => void options.refetch()}>Retry</Button>}>Models unavailable.</Notice>
          ) : <>
            <ModelPickerModal opened={picker} onClose={() => setPicker(false)} onSelect={setModel}
              groups={groupModels(options.data.models, options.data.providers ?? [])} model={model?.name ?? null} provider={model?.provider ?? null} />
            {model && <Text size="xs" ff="monospace">{[model.provider, model.name].filter(Boolean).join(' / ')}</Text>}
            <Button size="xs" variant="subtle" style={{ alignSelf: 'flex-start' }} disabled={!!created || open.isPending} onClick={() => setPicker(true)}>
              {model ? 'Change model' : 'Choose model'}
            </Button>
          </>}
          {open.isError && <Notice status="failed">{created ? 'Chat created but not linked. Retry to link the same chat.' : 'Could not create chat. Try again.'}</Notice>}
          <Group justify="flex-end">
            <Button size="xs" variant="light" disabled={!model} loading={open.isPending} onClick={() => model && open.mutate(model, {
              onSuccess: id => void navigate(`/chats/${encodeURIComponent(id)}`, { state: { taskModel: { sessionId: id, model: model.name, provider: model.provider } } }),
            })}>Open linked chat</Button>
          </Group>
        </Stack>
      </Surface>
    </Section>
  );
}

import { ActionIcon, Button, Group, Menu, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { IconDots } from '@tabler/icons-react';
import { useState } from 'react';
import classes from './Transcript.module.css';

export interface ClarifyPrompt {
  id: number;
  question: string;
  choices: unknown[] | null;
}

export interface ApprovalPrompt {
  request_id: string;
  command?: string;
  description?: string;
}

export type ApprovalChoice = 'once' | 'session' | 'always' | 'deny';

/** Sand dot + sand mono label: the turn is waiting on the reader (DESIGN.md §6.4). */
function PromptLabel({ children, aside }: { children: string; aside?: string }) {
  return (
    <Group justify="space-between" gap="xs" wrap="nowrap">
      <Group gap={8} wrap="nowrap">
        <span className={classes.waitDot} aria-hidden />
        <span className={classes.promptLabel}>{children}</span>
      </Group>
      {aside && <Text size="xs" c="dimmed">{aside}</Text>}
    </Group>
  );
}

/** Hermes asked the reader a question mid-turn; answered in place, where the turn paused. */
export function ClarifyCard({ prompt, onAnswer }: { prompt: ClarifyPrompt; onAnswer: (answer: string) => Promise<unknown> | void }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const choices = (prompt.choices ?? []).map(String);
  const answer = (value: string) => {
    setSent(true);
    setPicked(value);
    // A rejected answer leaves the question open so the reader can try again.
    Promise.resolve(onAnswer(value)).catch(() => {
      setSent(false);
      setPicked(null);
    });
  };
  return (
    <div className={classes.promptCard} data-kind="clarify" role="group" aria-label="Question">
      <Stack gap={10}>
        <PromptLabel>Question</PromptLabel>
        <Text size="sm" c="var(--astra-text)" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{prompt.question}</Text>
        {choices.length > 0 && (
          <Group gap={6}>
            {choices.map((choice) => (
              <UnstyledButton
                key={choice}
                className={classes.promptOption}
                data-selected={picked === choice || undefined}
                disabled={sent}
                onClick={() => answer(choice)}
              >
                {choice}
              </UnstyledButton>
            ))}
          </Group>
        )}
        <Group gap={6} wrap="nowrap">
          <TextInput
            size="xs"
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && text.trim() && !sent) answer(text.trim());
            }}
            placeholder={choices.length > 0 ? 'Something else…' : 'Type your answer'}
            aria-label="Answer"
            disabled={sent}
            style={{ flex: 1 }}
          />
          <Button size="xs" variant="light" disabled={!text.trim() || sent} onClick={() => answer(text.trim())}>Answer</Button>
        </Group>
      </Stack>
    </div>
  );
}

/** A command needs the reader's permission before the turn can continue. */
export function ApprovalCard({ prompt, onChoose }: { prompt: ApprovalPrompt; onChoose: (choice: ApprovalChoice) => Promise<unknown> | void }) {
  const [sent, setSent] = useState(false);
  const choose = (choice: ApprovalChoice) => {
    setSent(true);
    Promise.resolve(onChoose(choice)).catch(() => setSent(false));
  };
  return (
    <div className={classes.promptCard} data-kind="approval" role="group" aria-label="Approval needed">
      <Stack gap={10}>
        <PromptLabel>Approval needed</PromptLabel>
        {prompt.description && <Text size="sm" c="var(--astra-text)">{prompt.description}</Text>}
        {prompt.command && <pre className={classes.promptCommand}>{prompt.command}</pre>}
        {!prompt.description && !prompt.command && <Text size="sm" c="dimmed">Hermes needs permission to continue.</Text>}
        <Group gap={8} justify="space-between">
          <Group gap={8}>
            <Button size="sm" disabled={sent} onClick={() => choose('once')}>Approve once</Button>
            <Button size="sm" variant="light" disabled={sent} onClick={() => choose('session')}>Allow for this chat</Button>
          </Group>
          <Group gap={4}>
            <Button size="sm" variant="subtle" color="red" disabled={sent} onClick={() => choose('deny')}>Deny</Button>
            <Menu position="bottom-end">
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" disabled={sent} aria-label="More approval options">
                  <IconDots size={16} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item onClick={() => choose('always')}>Always allow this command</Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </Stack>
    </div>
  );
}

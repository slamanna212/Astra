import { Alert, Badge, Card, Group, Loader, SegmentedControl, SimpleGrid, Stack, Switch, Text, Title, useMantineColorScheme } from '@mantine/core';
import { IconAlertCircle, IconMoon, IconSun, IconDeviceDesktop } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { getStatus } from '../../api/auth';
import { queryKeys } from '../../api/queryKeys';
import { formatCount } from '../../lib/format';
import { type ActivityDisplayMode, type BusyTurnMode, type ChatFontSize, type UserBubbleStyle, updateUiPreferences, useUiPreferences } from '../../lib/uiPreferences';

function StatusFact({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div>
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
        {label}
      </Text>
      <Group gap={6} wrap="nowrap">
        {ok !== undefined && <span data-testid={`status-dot-${ok ? 'ok' : 'down'}`} style={{ width: 6, height: 6, borderRadius: '50%', background: ok ? 'var(--astra-ok)' : 'var(--astra-danger)', flexShrink: 0 }} />}
        <Text size="sm" ff={ok !== undefined ? 'monospace' : undefined}>
          {value}
        </Text>
      </Group>
    </div>
  );
}

export default function SettingsPage() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const prefs = useUiPreferences();
  const status = useQuery({ queryKey: queryKeys.status, queryFn: ({ signal }) => getStatus(signal) });

  return (
    <Stack p="md" gap="md" maw={720}>
      <Title order={1}>Settings</Title>

      <Card withBorder p="md">
        <Title order={3} mb="sm">
          Appearance
        </Title>
        <Stack gap="xs">
          <Text size="sm" c="dimmed">
            Color scheme
          </Text>
          <SegmentedControl
            aria-label="Color scheme"
            value={colorScheme}
            onChange={(value) => setColorScheme(value as 'light' | 'dark' | 'auto')}
            data={[
              { label: <Group gap={6} wrap="nowrap"><IconSun size={14} /><span>Light</span></Group>, value: 'light' },
              { label: <Group gap={6} wrap="nowrap"><IconMoon size={14} /><span>Dark</span></Group>, value: 'dark' },
              { label: <Group gap={6} wrap="nowrap"><IconDeviceDesktop size={14} /><span>Auto</span></Group>, value: 'auto' },
            ]}
          />
        </Stack>
      </Card>

      <Card withBorder p="md">
        <Title order={3} mb="sm">
          Chat
        </Title>
        <Stack gap="xs">
          <Text size="sm" c="dimmed">
            Font size
          </Text>
          <SegmentedControl
            aria-label="Chat font size"
            value={prefs.chatFontSize}
            onChange={(value) => updateUiPreferences({ chatFontSize: value as ChatFontSize })}
            data={[
              { label: 'Small', value: 'sm' },
              { label: 'Medium', value: 'md' },
              { label: 'Large', value: 'lg' },
              { label: 'Extra large', value: 'xl' },
            ]}
          />
          <Text size="sm" c="dimmed" mt="sm">
            Your messages
          </Text>
          <SegmentedControl
            aria-label="Your messages"
            value={prefs.userBubble}
            onChange={(value) => updateUiPreferences({ userBubble: value as UserBubbleStyle })}
            data={[
              { label: 'Neutral', value: 'neutral' },
              { label: 'Bot colour', value: 'bot' },
              { label: 'Edge rule', value: 'edge' },
            ]}
          />
          <Text size="sm" c="dimmed" mt="sm">
            Activity display
          </Text>
          <SegmentedControl
            aria-label="Chat activity display"
            value={prefs.activityDisplayMode}
            onChange={(value) => updateUiPreferences({ activityDisplayMode: value as ActivityDisplayMode })}
            data={[
              { label: 'Clean', value: 'clean' },
              { label: 'Standard', value: 'standard' },
              { label: 'Diagnostic', value: 'diagnostic' },
            ]}
          />
          <Text size="xs" c="dimmed">
            The default for every chat; a chat's header can override it. Clean shows one summary line per group of steps. Standard shows a collapsed step card that keeps failed steps visible. Diagnostic opens every step with its arguments and result.
          </Text>
          <Text size="sm" c="dimmed" mt="sm">
            While the agent is working, Enter will
          </Text>
          <SegmentedControl
            aria-label="Busy turn mode"
            value={prefs.busyTurnMode}
            onChange={(value) => updateUiPreferences({ busyTurnMode: value as BusyTurnMode })}
            data={[
              { label: 'Steer', value: 'steer' },
              { label: 'Queue', value: 'queue' },
              { label: 'Interrupt', value: 'interrupt' },
            ]}
          />
          <Text size="xs" c="dimmed">
            Steer folds your message into the running turn. Queue sends it when the turn finishes. Interrupt stops now; completed steps stay done.
          </Text>
          <Switch
            mt="sm"
            label="Show step progress above the composer"
            description="A 36px bar with the running turn's step count."
            checked={prefs.stepDock}
            onChange={(event) => updateUiPreferences({ stepDock: event.currentTarget.checked })}
          />
        </Stack>
      </Card>

      <Card withBorder p="md">
        <Group justify="space-between" mb="sm">
          <Title order={3}>System</Title>
          {status.data && (
            <Badge color={status.data.state_db_ok ? 'green' : 'red'}>
              {status.data.state_db_ok ? 'Healthy' : 'Degraded'}
            </Badge>
          )}
        </Group>

        {status.isPending && <Loader size="sm" />}
        {status.isError && (
          <Alert color="red" icon={<IconAlertCircle size={16} />} title="Failed to load system status">
            {status.error instanceof Error ? status.error.message : 'Could not reach the backend.'}
          </Alert>
        )}
        {status.data && (
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <StatusFact label="Astra version" value={`v${status.data.version}`} />
            <StatusFact label="State database" value={status.data.state_db_ok ? 'Connected' : 'Unreachable'} ok={status.data.state_db_ok} />
            <StatusFact label="Hermes home" value={status.data.hermes_home_exists ? 'Found' : 'Missing'} ok={status.data.hermes_home_exists} />
            <StatusFact label="Session count" value={formatCount(status.data.session_count)} />
            <StatusFact label="Journal mode" value={status.data.journal_mode ?? '—'} />
            <StatusFact
              label="Hermes source"
              value={status.data.hermes_src_configured ? (status.data.hermes_importable ? 'Configured, importable' : 'Configured, not importable') : 'Not configured'}
              ok={status.data.hermes_src_configured ? status.data.hermes_importable : undefined}
            />
          </SimpleGrid>
        )}
      </Card>
    </Stack>
  );
}

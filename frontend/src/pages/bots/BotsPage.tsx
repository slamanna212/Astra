import { ActionIcon, Box, Group, Menu, SimpleGrid, Stack, Text, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconDots, IconPlus, IconRobot } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getProfile, listProfiles, type ProfileDetail, type ProfileSummary } from '../../api/profiles';
import { queryKeys } from '../../api/queryKeys';
import { BotAvatar } from '../../components/BotAvatar';
import { currentProfile, pathForProfile } from '../../lib/profileScope';
import { BotEditor } from './BotEditor';
import { EmptyState, Notice, PageBody, PageHeader, Section, StatusBadge, StatusIcon } from '../../components/ui';
import { useContextAction } from '../../layout/contextAction';
import classes from './BotsPage.module.css';

/**
 * The Bots roster: one card per profile, with its picture and what it does. Clicking a card
 * opens that bot's chats, in its own Hermes home.
 */
export default function BotsPage() {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ProfileDetail | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // `/bots?new=1` (from the composer picker) opens the create sheet directly.
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditing(null);
    setEditorOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const openNew = () => {
    setEditing(null);
    setEditorOpen(true);
  };
  useContextAction({ label: 'New bot', icon: IconPlus, onClick: openNew, phone: { label: 'New bot', icon: IconPlus, onClick: openNew } });

  const roster = useQuery({
    queryKey: queryKeys.profiles.list,
    queryFn: ({ signal }) => listProfiles(signal),
    refetchOnWindowFocus: true,
  });

  const openEditor = useMutation({
    mutationFn: (name: string) => getProfile(name),
    onSuccess: (detail) => {
      setEditing(detail);
      setEditorOpen(true);
    },
    onError: (err: Error) => notifications.show({ color: 'red', message: err.message }),
  });

  const profiles = (roster.data?.items ?? []).filter((row) => !row.hidden || row.name === currentProfile);
  const sections = groupBySection(profiles);

  return (
    <PageBody maw={1200}>
      <PageHeader title="Bots" description="Each bot has its own memory, skills and model. Pick one to talk to." />

      {roster.isPending ? (
        <Text size="sm" c="dimmed">Loading bots…</Text>
      ) : roster.isError ? (
        <Notice status="failed" title="Could not load bots">{(roster.error as Error).message}</Notice>
      ) : profiles.length === 0 ? (
        <EmptyState icon={<IconRobot size={18} />} title="No bots yet">Create one with New bot.</EmptyState>
      ) : (
        <Stack gap="xl">
          {sections.map(([section, rows]) => {
            const grid = (
              <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }} spacing="sm">
                {rows.map((row) => (
                  <BotCard
                    key={row.name}
                    profile={row}
                    active={row.name === currentProfile}
                    onEdit={() => openEditor.mutate(row.name)}
                  />
                ))}
              </SimpleGrid>
            );
            return section ? (
              <Section key={section} label={section} count={rows.length}>{grid}</Section>
            ) : (
              <Box key="all">{grid}</Box>
            );
          })}
        </Stack>
      )}

      <BotEditor opened={editorOpen} onClose={() => setEditorOpen(false)} profile={editing} />
    </PageBody>
  );
}

function groupBySection(rows: ProfileSummary[]): [string | null, ProfileSummary[]][] {
  const groups = new Map<string | null, ProfileSummary[]>();
  for (const row of rows) {
    const key = row.section?.trim() || null;
    const bucket = groups.get(key);
    if (bucket) bucket.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()].sort(([a], [b]) => {
    if (a === null) return -1;
    if (b === null) return 1;
    return a.localeCompare(b);
  });
}

interface BotCardProps {
  profile: ProfileSummary;
  active: boolean;
  onEdit: () => void;
}

function BotCard({ profile, active, onEdit }: BotCardProps) {
  const target = pathForProfile(profile.name, '/chats');

  return (
    <Box className={classes.card} data-active={active || undefined} data-bot={profile.name}>
      <Group gap="sm" wrap="nowrap" align="flex-start">
        {active ? (
          // Same profile: an ordinary in-document route change.
          <Link to="/chats" className={classes.avatarLink} aria-label={`Open ${profile.title}`}>
            <BotAvatar profile={profile} size={44} busy={profile.running} />
          </Link>
        ) : (
          // Another profile: a new document, so no cache, promise or stream can cross over.
          <a href={target} className={classes.avatarLink} aria-label={`Open ${profile.title}`}>
            <BotAvatar profile={profile} size={44} busy={profile.running} />
          </a>
        )}
        <Box style={{ minWidth: 0, flex: 1 }}>
          <Group gap={6} wrap="nowrap" justify="space-between">
            <Text className={classes.botName} truncate>
              {profile.title}
            </Text>
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${profile.title}`}>
                  <IconDots size={16} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item component="a" href={target}>
                  Open chats
                </Menu.Item>
                <Menu.Item onClick={onEdit}>Edit bot</Menu.Item>
                {!active && !profile.is_default && (
                  <Menu.Item component="a" href={pathForProfile(profile.name, '/settings')}>
                    Settings
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </Group>
          <Text className={classes.botDescription} lineClamp={2}>
            {profile.description || (profile.is_default ? 'The original assistant' : 'No description yet')}
          </Text>
        </Box>
      </Group>

      <Group gap={8} mt="sm" wrap="wrap">
        {profile.running && (
          <Tooltip label="Working on a turn">
            <span className={classes.working}><StatusIcon status="running" label="Working" /> working</span>
          </Tooltip>
        )}
        {active && <StatusBadge status="running">Current</StatusBadge>}
        {profile.credentials_ready === false && (
          <Tooltip label="No provider credentials yet. This bot can't answer until a key is available.">
            <span><StatusBadge status="waiting">No key</StatusBadge></span>
          </Tooltip>
        )}
        {profile.model && <span className={classes.meta} title={profile.model}>{shortModel(profile.model)}</span>}
        {profile.is_default && <span className={classes.meta}>home</span>}
      </Group>
    </Box>
  );
}

function shortModel(model: string): string {
  const tail = model.includes('/') ? model.split('/').pop() ?? model : model;
  return tail.length > 22 ? `${tail.slice(0, 21)}…` : tail;
}

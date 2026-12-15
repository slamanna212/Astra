import { ActionIcon, AppShell, Box, Burger, Center, Group, Loader, Menu, NavLink, Skeleton, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { spotlight } from '@mantine/spotlight';
import { IconCheck, IconChevronLeft, IconLogout, IconPlus, IconSearch, IconSettings } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, Suspense, useEffect } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { apiFetch } from '../api/client';
import { getHealth, logout } from '../api/auth';
import { useDocumentTitle } from './useDocumentTitle';
import { useTurnNotifications } from './useTurnNotifications';
import { listProfiles, type ProfileSummary } from '../api/profiles';
import { queryKeys } from '../api/queryKeys';
import { markSignedOut } from '../auth/session';
import { BotAvatar } from '../components/BotAvatar';
import { BrandMark } from '../components/BrandMark';
import { SearchSpotlight } from '../components/SearchSpotlight';
import { applyChromeColor } from '../lib/profileChrome';
import { currentProfile, profileQueryKey, switchProfile } from '../lib/profileScope';
import { CHAT_FONT_SIZES, useUiPreferences } from '../lib/uiPreferences';
import type { Task } from '../pages/chats/turnIdentity';
import classes from './AppLayout.module.css';
import { usePageContextAction, usePhoneHeaderTitle, type ContextAction } from './contextAction';
import { matchNavItem, NAV_GROUPS, NAV_ITEMS } from './navItems';
import { useNewChat } from './useNewChat';

/** Shorter on phones, where vertical space goes to the conversation. */
const HEADER_HEIGHT = { base: 40, sm: 48 };

/** The single white header button (DESIGN.md §2.3). Icon + label from `sm` up, icon-only below. */
function ContextActionButton({ action, phone }: { action: ContextAction; phone: boolean }) {
  const shown = phone && action.phone ? action.phone : action;
  const Icon = shown.icon;
  const navigate = useNavigate();
  const run = () => {
    if (shown.onClick) shown.onClick();
    else if (shown.to) void navigate(shown.to);
  };
  if (phone) {
    return (
      <Tooltip label={shown.label} openDelay={300}>
        <ActionIcon
          size={32}
          className={classes.contextAction}
          aria-label={shown.label}
          loading={shown.loading}
          disabled={shown.disabled}
          onClick={run}
        >
          <Icon size={18} stroke={1.8} />
        </ActionIcon>
      </Tooltip>
    );
  }
  return (
    <UnstyledButton
      className={classes.contextAction}
      onClick={run}
      disabled={shown.disabled || shown.loading}
      data-loading={shown.loading || undefined}
    >
      {shown.loading ? <Loader size={14} color="currentColor" /> : <Icon size={16} stroke={1.8} />}
      <span>{shown.label}</span>
    </UnstyledButton>
  );
}

/** Navbar footer → Menu: switch bot, Settings, Log out (DESIGN.md §2.4). */
function ProfileMenu({
  profiles,
  active,
  online,
  version,
  onLogout,
  loggingOut,
  onNavigate,
  phone,
}: {
  phone: boolean;
  profiles: ProfileSummary[];
  active: ProfileSummary | undefined;
  online: boolean | null;
  version: string | null;
  onLogout: () => void;
  loggingOut: boolean;
  onNavigate: () => void;
}) {
  const statusLine = `${online === null ? 'checking' : online ? 'online' : 'offline'}${version ? ` · v${version}` : ''}`;
  const avatar = active
    ? <BotAvatar profile={active} size={32} />
    : <Skeleton circle height={32} width={32} />;
  return (
    // On phone the drawer is full width, so "right" would open off-screen: open upward instead.
    <Menu position={phone ? 'top' : 'right-end'} offset={phone ? 6 : 10} width={phone ? 'target' : 260} withinPortal shadow="md" radius="md">
      <Menu.Target>
        <UnstyledButton className={classes.profileTrigger} aria-label={`Bot menu: ${active?.title ?? currentProfile}, agent ${statusLine}`}>
          <span className={classes.profileAvatar}>
            {avatar}
            <span className={classes.profileDot} data-online={online ?? undefined} />
          </span>
          <span className={classes.profileText}>
            <span className={classes.profileName}>{active?.title ?? currentProfile}</span>
            <span className={classes.profileMeta}>{statusLine}</span>
          </span>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown p={6}>
        <Group gap={10} px={8} py={6} wrap="nowrap">
          {active ? <BotAvatar profile={active} size={28} /> : null}
          <Box miw={0}>
            <Text size="sm" fw={600} truncate>{active?.title ?? currentProfile}</Text>
            <Text size="xs" c="dimmed" ff="monospace">{statusLine}</Text>
          </Box>
        </Group>
        <Menu.Divider />
        <Menu.Label className="astraLabel">Switch bot</Menu.Label>
        {profiles.map((row) => (
          <Menu.Item
            key={row.name}
            leftSection={<BotAvatar profile={row} size={18} busy={row.running} />}
            rightSection={row.name === currentProfile ? <IconCheck size={14} color="var(--astra-primary)" /> : null}
            onClick={() => {
              if (row.name !== currentProfile) switchProfile(row.name, '/chats', '');
            }}
          >
            {row.title}
          </Menu.Item>
        ))}
        <Menu.Divider />
        <Menu.Item component={Link} to="/settings" leftSection={<IconSettings size={15} />} onClick={onNavigate}>
          Settings
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item color="red" leftSection={<IconLogout size={15} />} onClick={onLogout} disabled={loggingOut}>
          Log out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

export function AppLayout() {
  const [opened, { toggle, close }] = useDisclosure(false);
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const prefs = useUiPreferences();
  const phone = useMediaQuery('(max-width: 47.99em)') ?? false;
  useTurnNotifications();

  useEffect(() => {
    document.documentElement.style.setProperty('--astra-chat-font-size', `${CHAT_FONT_SIZES[prefs.chatFontSize]}px`);
  }, [prefs.chatFontSize]);
  useEffect(() => {
    document.documentElement.dataset.bubble = prefs.userBubble;
  }, [prefs.userBubble]);

  // Same roster query the gate and bot picker use, so this costs no extra request.
  const roster = useQuery({
    queryKey: queryKeys.profiles.list,
    queryFn: ({ signal }) => listProfiles(signal),
    staleTime: 30_000,
  });
  const profiles = (roster.data?.items ?? []).filter((row) => !row.hidden || row.name === currentProfile);
  const activeProfile = roster.data?.items.find((row) => row.name === currentProfile);
  const chromeColor = activeProfile?.color ?? null;

  useEffect(() => {
    if (roster.data) applyChromeColor(chromeColor);
  }, [roster.data, chromeColor]);

  const health = useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => getHealth(signal),
    staleTime: Infinity,
  });

  // Task center's own query (same key, same 5s cadence): drives the sand "needs you" dot.
  const tasks = useQuery({
    queryKey: profileQueryKey(['tasks'] as const),
    queryFn: ({ signal }) => apiFetch<{ active: Task[]; history: Task[] }>('/tasks', { signal }),
    refetchInterval: 5000,
  });
  const waiting = tasks.data?.active.filter((task) => task.status === 'waiting').length ?? 0;

  const activeNavItem = matchNavItem(location.pathname);
  const inDetail = Boolean(activeNavItem?.hasDetail && location.pathname.length > activeNavItem.to.length + 1);
  const phoneTitle = usePhoneHeaderTitle();
  const sectionLabel = phone && inDetail && phoneTitle ? phoneTitle : activeNavItem?.label;
  // Tab title: the open chat's name in a detail view, else the section; live counts lead.
  useDocumentTitle(inDetail && phoneTitle ? phoneTitle : activeNavItem?.label);

  const newChat = useNewChat();
  const pageAction = usePageContextAction();
  const fallback: ContextAction = {
    label: 'New chat',
    icon: IconPlus,
    onClick: () => newChat.mutate(),
    loading: newChat.isPending,
  };
  const action = pageAction ?? activeNavItem?.action ?? fallback;

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSettled: (_data, error) => {
      if (error) {
        notifications.show({ color: 'red', title: 'Logout failed', message: error.message });
        return;
      }
      queryClient.setQueryData(queryKeys.auth.me, false);
      void Promise.resolve(navigate('/login', { replace: true })).then(() => markSignedOut(queryClient));
    },
  });

  const showBack = phone && (inDetail || activeNavItem?.to === '/settings');
  const goBack = () => {
    if (activeNavItem?.to === '/settings') void navigate(-1);
    else if (activeNavItem) void navigate(activeNavItem.to);
  };

  return (
    <AppShell
      header={{ height: HEADER_HEIGHT }}
      navbar={{
        width: { base: 240, sm: 60 },
        breakpoint: 'sm',
        collapsed: { mobile: !opened },
      }}
      padding={0}
    >
      <SearchSpotlight />
      <AppShell.Header withBorder={false} className={classes.shellChrome}>
        <div className={`${classes.headerInner} ${classes.headerGrid}`}>
          <Group gap="sm" wrap="nowrap" miw={0}>
            {showBack ? (
              <ActionIcon variant="transparent" className={classes.headerIconBtn} size={30} aria-label="Back" onClick={goBack} hiddenFrom="sm">
                <IconChevronLeft size={20} stroke={1.8} />
              </ActionIcon>
            ) : (
              <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" color="var(--astra-chrome-text)" aria-label="Toggle navigation" />
            )}
            <span className={classes.brand}>
              <BrandMark size={22} />
              <span className={classes.brandTitle}>Astra</span>
            </span>
            {sectionLabel && (
              <>
                <span className={classes.brandDivider}>/</span>
                <span className={classes.brandSection}>{sectionLabel}</span>
              </>
            )}
          </Group>
          <UnstyledButton
            className={classes.searchTrigger}
            onClick={() => spotlight.open()}
            aria-label="Search (Ctrl/Cmd+K)"
          >
            <IconSearch size={15} stroke={1.5} />
            <span className={classes.searchLabel}>Search</span>
            <span className={classes.searchShortcut}>⌘K</span>
          </UnstyledButton>
          <Group gap="xs" wrap="nowrap" justify="flex-end">
            <ContextActionButton action={action} phone={phone} />
          </Group>
        </div>
      </AppShell.Header>

      <AppShell.Navbar p="xs" withBorder={false} className={classes.shellChrome} zIndex={opened ? 103 : undefined}>
        <AppShell.Section grow>
          {NAV_GROUPS.map((group, groupIndex) => {
            const items = NAV_ITEMS.filter((item) => item.group === group.id);
            if (!items.length) return null;
            return (
              <Fragment key={group.id}>
                {groupIndex > 0 && <div className={classes.navRule} aria-hidden />}
                <div className={classes.navGroupLabel}>{group.label}</div>
                {items.map((item) => {
                  const active = item === activeNavItem;
                  const dot = item.to === '/tasks' && waiting > 0;
                  return (
                    <Tooltip key={item.to} label={dot ? `${item.label} · ${waiting} need${waiting === 1 ? 's' : ''} you` : item.label} position="right" openDelay={200} visibleFrom="sm">
                      <NavLink
                        component={Link}
                        to={item.to}
                        label={item.label}
                        aria-label={dot ? `${item.label}, ${waiting} waiting` : undefined}
                        leftSection={
                          <span className={classes.navIcon}>
                            <item.icon size={20} stroke={1.6} />
                            {dot && <span className={classes.navDot} data-testid="needs-you-dot" />}
                          </span>
                        }
                        active={active}
                        aria-current={active ? 'page' : undefined}
                        onClick={close}
                        className={classes.navItem}
                        classNames={{ root: active ? classes.navItemActive : undefined, body: classes.navItemBody, section: classes.navItemSection }}
                      />
                    </Tooltip>
                  );
                })}
              </Fragment>
            );
          })}
        </AppShell.Section>
        <AppShell.Section className={classes.profileSection}>
          <ProfileMenu
            profiles={profiles}
            active={activeProfile}
            online={health.data ? health.data.state_db.ok : null}
            version={health.data?.version ?? null}
            onLogout={() => logoutMutation.mutate()}
            loggingOut={logoutMutation.isPending}
            onNavigate={close}
            phone={phone}
          />
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main h="100dvh" className={classes.shellChrome}>
        <div className={classes.contentShell}>
          <Suspense
            fallback={
              <Center h="calc(100dvh - var(--app-shell-header-offset, 0rem))">
                <Loader />
              </Center>
            }
          >
            <Outlet />
          </Suspense>
        </div>
      </AppShell.Main>
    </AppShell>
  );
}

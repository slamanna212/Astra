import { useState, type ReactNode } from 'react';
import { Button, Menu, SegmentedControl, Switch, Text, UnstyledButton, useMantineColorScheme } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconChevronRight } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { getStatus, logout } from '../../api/auth';
import { queryKeys } from '../../api/queryKeys';
import { KeyValue, Notice, PageBody, StatusBadge } from '../../components/ui';
import { formatCount } from '../../lib/format';
import { currentProfile } from '../../lib/profileScope';
import {
  type ActivityDisplayMode, type BusyTurnMode, type ChatFontSize, type NotifyLevel, type UserBubbleStyle,
  updateUiPreferences, useUiPreferences,
} from '../../lib/uiPreferences';
import classes from './Settings.module.css';

type SectionKey = 'appearance' | 'chat' | 'notifications' | 'account';

const SECTIONS: { key: SectionKey; label: string; description: string }[] = [
  { key: 'appearance', label: 'Appearance', description: 'How Astra looks in this browser.' },
  { key: 'chat', label: 'Chat', description: 'These settings apply in this browser, for every bot.' },
  { key: 'notifications', label: 'Notifications', description: "When Astra tells you about chats while it isn't in view." },
  { key: 'account', label: 'Account', description: 'This Astra server and your sign-in.' },
];

type Option<T extends string> = { value: T; label: string; long?: string };

/**
 * One setting row: label + description on the left, control on the right (DESIGN.md §5).
 * On phone the control collapses to the current value and a menu.
 */
function Row<T extends string>({
  label,
  description,
  value,
  options,
  onChange,
  phone,
  aria,
}: {
  label: string;
  description?: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  phone: boolean;
  aria: string;
}) {
  const current = options.find((o) => o.value === value) ?? options[0]!;
  return (
    <div className={classes.row}>
      <div className={classes.rowText}>
        <div className={classes.rowLabel}>{label}</div>
        {description && !phone && <div className={classes.rowDescription}>{description}</div>}
      </div>
      {phone ? (
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <UnstyledButton className={classes.rowValue} aria-label={`${aria}: ${current.long ?? current.label}`}>
              {current.long ?? current.label}
              <IconChevronRight size={14} />
            </UnstyledButton>
          </Menu.Target>
          <Menu.Dropdown>
            {options.map((o) => (
              <Menu.Item key={o.value} onClick={() => onChange(o.value)} fw={o.value === value ? 600 : undefined}>
                {o.long ?? o.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      ) : (
        <SegmentedControl
          size="xs"
          withItemsBorders={false}
          aria-label={aria}
          value={value}
          onChange={(next) => onChange(next as T)}
          data={options.map((o) => ({ value: o.value, label: o.label }))}
        />
      )}
    </div>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <div className={classes.rows}>{children}</div>;
}

const BUBBLES: { value: UserBubbleStyle; label: string; short: string }[] = [
  { value: 'neutral', label: 'Neutral', short: 'Neutral' },
  { value: 'bot', label: 'Bot colour', short: 'Bot colour' },
  { value: 'edge', label: 'Edge rule', short: 'Edge' },
];

/** The three "Your messages" styles as previews you pick from. */
function BubblePicker({ phone }: { phone: boolean }) {
  const { userBubble } = useUiPreferences();
  return (
    <div className={classes.bubbles} role="radiogroup" aria-label="Your messages">
      {BUBBLES.map((b) => (
        <UnstyledButton
          key={b.value}
          role="radio"
          aria-checked={userBubble === b.value}
          className={classes.bubbleOption}
          data-selected={userBubble === b.value || undefined}
          onClick={() => updateUiPreferences({ userBubble: b.value })}
        >
          <span className={classes.bubbleStage} aria-hidden>
            <span className={classes.sample} data-style={b.value}>{phone ? '' : 'Check Argo CD'}</span>
          </span>
          <span className={classes.bubbleLabel}>
            {!phone && <span className={classes.radio} data-on={userBubble === b.value || undefined} />}
            {phone ? b.short : b.label}
          </span>
        </UnstyledButton>
      ))}
    </div>
  );
}

function Appearance({ phone }: { phone: boolean }) {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  return (
    <Rows>
      <Row
        phone={phone}
        aria="Color scheme"
        label="Colour scheme"
        description="Auto follows your device."
        value={colorScheme}
        onChange={(value) => setColorScheme(value)}
        options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Auto' }]}
      />
    </Rows>
  );
}

function Chat({ phone }: { phone: boolean }) {
  const prefs = useUiPreferences();
  return (
    <>
      <div className="astraLabel">Your messages</div>
      <BubblePicker phone={phone} />
      <Rows>
        <Row<ChatFontSize>
          phone={phone}
          aria="Chat font size"
          label="Font size"
          description="Transcript and composer"
          value={prefs.chatFontSize}
          onChange={(chatFontSize) => updateUiPreferences({ chatFontSize })}
          options={[
            { value: 'sm', label: 'S', long: 'Small' },
            { value: 'md', label: 'M', long: 'Medium' },
            { value: 'lg', label: 'L', long: 'Large' },
            { value: 'xl', label: 'XL', long: 'Extra large' },
          ]}
        />
        <Row<ActivityDisplayMode>
          phone={phone}
          aria="Chat activity display"
          label={phone ? 'Activity display' : 'Default activity display'}
          description="Each chat can override this from its header"
          value={prefs.activityDisplayMode}
          onChange={(activityDisplayMode) => updateUiPreferences({ activityDisplayMode })}
          options={[{ value: 'clean', label: 'Clean' }, { value: 'standard', label: 'Standard' }, { value: 'diagnostic', label: 'Diagnostic' }]}
        />
        <Row<BusyTurnMode>
          phone={phone}
          aria="Busy turn mode"
          label={phone ? 'Enter while running' : 'While the agent is working, Enter will'}
          description="The send menu always offers all three"
          value={prefs.busyTurnMode}
          onChange={(busyTurnMode) => updateUiPreferences({ busyTurnMode })}
          options={[{ value: 'steer', label: 'Steer' }, { value: 'queue', label: 'Queue' }, { value: 'interrupt', label: 'Interrupt' }]}
        />
        <div className={classes.row}>
          <label className={classes.rowText} htmlFor="step-dock">
            <span className={classes.rowLabel}>{phone ? 'Step progress dock' : 'Show step progress above the composer'}</span>
          </label>
          <Switch
            id="step-dock"
            aria-label="Show step progress above the composer"
            checked={prefs.stepDock}
            onChange={(event) => updateUiPreferences({ stepDock: event.currentTarget.checked })}
          />
        </div>
      </Rows>
    </>
  );
}

function Notifications({ phone }: { phone: boolean }) {
  const { notify } = useUiPreferences();
  const supported = typeof Notification !== 'undefined';
  const [permission, setPermission] = useState(supported ? Notification.permission : 'denied');
  const choose = async (value: NotifyLevel) => {
    if (value !== 'off' && supported && Notification.permission === 'default') {
      setPermission(await Notification.requestPermission());
    }
    updateUiPreferences({ notify: value });
  };
  return (
    <>
      <Rows>
        <Row<NotifyLevel>
          phone={phone}
          aria="Notify me"
          label="Notify me"
          description="Only while Astra is in the background. Notifications never include chat text."
          value={notify}
          onChange={(value) => void choose(value)}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'needs_you', label: 'Needs you', long: 'When a chat needs me' },
            { value: 'all', label: 'Needs you + done', long: 'Needs me, or a turn finishes' },
          ]}
        />
      </Rows>
      {!supported && <Notice>This browser doesn't support notifications.</Notice>}
      {supported && notify !== 'off' && permission === 'denied' && (
        <Notice>Notifications are blocked for this site. Allow them in your browser's site settings, then come back.</Notice>
      )}
    </>
  );
}

function Account() {
  const status = useQuery({ queryKey: queryKeys.status, queryFn: ({ signal }) => getStatus(signal) });
  const queryClient = useQueryClient();
  // Same as the profile menu's Sign out: clearing the session sends the auth guard to /login.
  const signOut = useMutation({ mutationFn: logout, onSuccess: () => queryClient.setQueryData(queryKeys.auth.me, false) });
  const data = status.data;
  return (
    <>
      <div className={classes.panel}>
        <div className={classes.panelHead}>
          <span className="astraLabel">System</span>
          {data && <StatusBadge status={data.state_db_ok ? 'completed' : 'failed'}>{data.state_db_ok ? 'Healthy' : 'Degraded'}</StatusBadge>}
        </div>
        {status.isPending && <Text size="sm" c="dimmed">Checking…</Text>}
        {status.isError && (
          <Notice status="failed" title="Failed to load system status">
            {status.error instanceof Error ? status.error.message : 'Could not reach the backend.'}
          </Notice>
        )}
        {data && (
          <KeyValue
            items={[
              { label: 'Astra version', value: `v${data.version}`, mono: true },
              { label: 'Bot', value: currentProfile },
              { label: 'State database', value: data.state_db_ok ? 'Connected' : 'Unreachable' },
              { label: 'Hermes home', value: data.hermes_home_exists ? 'Found' : 'Missing' },
              { label: 'Chats', value: formatCount(data.session_count) },
              { label: 'Journal mode', value: data.journal_mode ?? '—', mono: true },
              {
                label: 'Hermes source',
                value: data.hermes_src_configured ? (data.hermes_importable ? 'Configured, importable' : 'Configured, not importable') : 'Not configured',
              },
            ]}
          />
        )}
      </div>
      <Rows>
        <div className={classes.row}>
          <div className={classes.rowText}>
            <div className={classes.rowLabel}>Sign out</div>
            <div className={classes.rowDescription}>Ends this browser's session. Running chats keep going on the server.</div>
          </div>
          <Button size="xs" variant="light" color="red" loading={signOut.isPending} onClick={() => signOut.mutate()}>Sign out</Button>
        </div>
      </Rows>
    </>
  );
}

const CONTENT: Record<SectionKey, (props: { phone: boolean }) => ReactNode> = {
  appearance: Appearance,
  chat: Chat,
  notifications: Notifications,
  account: Account,
};

export default function SettingsPage() {
  const phone = Boolean(useMediaQuery('(max-width: 48em)'));
  const [params, setParams] = useSearchParams();
  const requested = params.get('section') as SectionKey | null;
  const active = SECTIONS.find((s) => s.key === requested) ?? SECTIONS[1]!;

  if (phone) {
    // Phone: every section in one scroll, each under its eyebrow (the header already says Settings).
    return (
      <PageBody gap="lg">
        <span className={classes.phoneTop} aria-hidden />
        {[...SECTIONS].sort((a, b) => Number(b.key === 'chat') - Number(a.key === 'chat')).map((section) => {
          const Content = CONTENT[section.key];
          return (
            <section key={section.key} className={classes.section} aria-label={section.label}>
              {section.key !== 'chat' && <div className="astraLabel">{section.label}</div>}
              <Content phone />
            </section>
          );
        })}
      </PageBody>
    );
  }

  const Content = CONTENT[active.key];
  return (
    <PageBody maw={1040}>
      <div className={classes.layout}>
        <nav className={classes.nav} aria-label="Settings sections">
          <div className={classes.navTitle}>Settings</div>
          {SECTIONS.map((section) => (
            <UnstyledButton
              key={section.key}
              className={classes.navItem}
              data-active={section.key === active.key || undefined}
              aria-current={section.key === active.key ? 'page' : undefined}
              onClick={() => setParams({ section: section.key }, { replace: true })}
            >
              {section.label}
            </UnstyledButton>
          ))}
        </nav>
        <section className={classes.section} aria-label={active.label}>
          <div>
            <h2 className={classes.sectionTitle}>{active.label}</h2>
            <Text size="sm" c="dimmed">{active.description}</Text>
          </div>
          <Content phone={false} />
        </section>
      </div>
    </PageBody>
  );
}

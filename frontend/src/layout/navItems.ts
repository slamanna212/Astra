import { currentProfile } from '../lib/profileScope';
import {
  IconCalendar,
  IconWorld,
  IconPlug,
  IconGitPullRequest,
  IconListCheck,
  IconBrain,
  IconChartBar,
  IconClock,
  IconFileText,
  IconFolder,
  IconMessages,
  IconRobot,
  IconSettings,
  IconSparkles,
  type Icon,
} from '@tabler/icons-react';
import type { ContextAction } from './contextAction';

/** Nav groups (DESIGN.md §2.5). Data-driven so the grouping can be rearranged here alone. */
export type NavGroup = 'work' | 'agent' | 'system';

export const NAV_GROUPS: { id: NavGroup; label: string }[] = [
  { id: 'work', label: 'Work' },
  { id: 'agent', label: 'Agent' },
  { id: 'system', label: 'System' },
];

export interface NavItem {
  label: string;
  to: string;
  icon: Icon;
  group: NavGroup;
  /** The route's default header action; a page can override it with useContextAction. */
  action?: ContextAction;
  /** Routes with a detail view: on phone a detail path shows a back chevron to `to`. */
  hasDetail?: boolean;
}

const items: NavItem[] = [
  { label: 'Chats', to: '/chats', icon: IconMessages, group: 'work', hasDetail: true },
  { label: 'Today', to: '/today', icon: IconCalendar, group: 'work', hasDetail: true },
  { label: 'Task center', to: '/tasks', icon: IconListCheck, group: 'work' },
  { label: 'Artifacts & review', to: '/deliverables', icon: IconGitPullRequest, group: 'work' },
  { label: 'Scheduled tasks', to: '/cron', icon: IconClock, group: 'agent', hasDetail: true },
  { label: 'Skills', to: '/skills', icon: IconSparkles, group: 'agent', hasDetail: true },
  { label: 'Memories', to: '/memories', icon: IconBrain, group: 'agent' },
  { label: 'Bots', to: '/bots', icon: IconRobot, group: 'agent' },
  { label: 'Capabilities', to: '/capabilities', icon: IconPlug, group: 'agent' },
  { label: 'Browser', to: '/browser-activity', icon: IconWorld, group: 'system' },
  { label: 'Files', to: '/files', icon: IconFolder, group: 'system' },
  { label: 'Insights', to: '/insights', icon: IconChartBar, group: 'system' },
  { label: 'Logs', to: '/logs', icon: IconFileText, group: 'system' },
];

export const NAV_ITEMS = items.filter(item => !(currentProfile !== 'default' && item.to === '/capabilities') && !(currentProfile === 'work' && item.to === '/memories'));

/** Settings lives in the profile menu (DESIGN.md §2.4), not the nav; it still names the header section. */
export const SETTINGS_ITEM: NavItem = { label: 'Settings', to: '/settings', icon: IconSettings, group: 'system' };

/** The nav item whose route contains this path. */
export function matchNavItem(pathname: string): NavItem | undefined {
  return [...NAV_ITEMS, SETTINGS_ITEM].find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
}

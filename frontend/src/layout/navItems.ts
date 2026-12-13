import { currentProfile } from '../lib/profileScope';
import {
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

export interface NavItem {
  label: string;
  to: string;
  icon: Icon;
}

const items: NavItem[] = [
  { label: 'Chats', to: '/chats', icon: IconMessages },
  { label: 'Browser', to: '/browser-activity', icon: IconWorld },
  { label: 'Capabilities', to: '/capabilities', icon: IconPlug },
  { label: 'Artifacts & review', to: '/deliverables', icon: IconGitPullRequest },
  { label: 'Task center', to: '/tasks', icon: IconListCheck },
  { label: 'Scheduled tasks', to: '/cron', icon: IconClock },
  { label: 'Skills', to: '/skills', icon: IconSparkles },
  { label: 'Memories', to: '/memories', icon: IconBrain },
  { label: 'Bots', to: '/bots', icon: IconRobot },
  { label: 'Files', to: '/files', icon: IconFolder },
  { label: 'Insights', to: '/insights', icon: IconChartBar },
  { label: 'Logs', to: '/logs', icon: IconFileText },
  { label: 'Settings', to: '/settings', icon: IconSettings },
];

export const NAV_ITEMS = items.filter(item => !(currentProfile !== 'default' && item.to === '/capabilities') && !(currentProfile === 'work' && item.to === '/memories'));

import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IconWorld } from '@tabler/icons-react';
import { describe, expect, it } from 'vitest';
import { render } from '../../test/render';
import {
  EmptyState,
  Inventory,
  KeyValue,
  ListGroup,
  ListRow,
  Notice,
  PageHeader,
  Section,
  ShortId,
  StatusBadge,
  StatusIcon,
  StepProgress,
  countSteps,
} from '.';

describe('StepProgress', () => {
  it('draws one segment per step at 24 steps or fewer, in done/failed/running/pending order', () => {
    const { container } = render(<StepProgress variant="bar" counts={{ done: 8, failed: 1, running: 2, total: 11 }} />);
    const segments = [...container.querySelectorAll('[data-state]')].map((node) => node.getAttribute('data-state'));
    expect(segments).toHaveLength(11);
    expect(segments.slice(0, 8).every((state) => state === 'done')).toBe(true);
    expect(segments[8]).toBe('failed');
    expect(segments.slice(9)).toEqual(['running', 'running']);
    expect(screen.getByLabelText('8 of 11 steps, 2 running, 1 failed')).toBeInTheDocument();
  });

  it('switches to proportional sections above 24 steps', () => {
    const { container } = render(<StepProgress variant="bar" counts={{ done: 52, failed: 2, running: 1, total: 64 }} />);
    expect(container.querySelectorAll('[data-state]')).toHaveLength(0);
    expect(container.querySelector('.mantine-Progress-root')).not.toBeNull();
  });

  it('mini shows the compact count', () => {
    render(<StepProgress variant="mini" counts={{ done: 8, failed: 0, running: 1, total: 11 }} />);
    expect(screen.getByRole('img', { name: '8 of 11 steps, 1 running' })).toHaveTextContent('8/11');
  });

  it('inline keeps the "X of Y steps" text and only names non-zero extras', () => {
    render(<StepProgress title="Checking infra" counts={{ done: 3, failed: 0, running: 1, total: 4 }} />);
    expect(screen.getByLabelText('Task progress')).toHaveTextContent('3 of 4 steps · 1 running');
    expect(screen.getByLabelText('Task progress')).not.toHaveTextContent('failed');
  });

  it('dock offers a jump to the activity', async () => {
    let jumped = false;
    render(<StepProgress variant="dock" counts={{ done: 1, failed: 0, running: 1, total: 2 }} onJump={() => { jumped = true; }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show activity' }));
    expect(jumped).toBe(true);
  });

  it('countSteps reduces a list of states', () => {
    expect(countSteps(['done', 'done', 'failed', 'running', 'pending'])).toEqual({ done: 2, failed: 1, running: 1, total: 5 });
  });
});

describe('status components', () => {
  it('StatusBadge and StatusIcon take their colour and label from the status map', () => {
    render(<><StatusBadge status="timeout" /><StatusIcon status="waiting" /></>);
    expect(screen.getByText('Failed').closest('[data-status]')).toHaveAttribute('data-status', 'failed');
    expect(screen.getByRole('img', { name: 'Needs you' })).toHaveAttribute('data-status', 'waiting');
  });

  it('Notice renders failures as alerts and attention as status', () => {
    render(<><Notice status="failed">Broken</Notice><Notice status="waiting" action={<button>Retry</button>}>Check this</Notice></>);
    expect(screen.getByRole('alert')).toHaveTextContent('Broken');
    expect(screen.getByRole('status')).toHaveTextContent('Check this');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('layout components', () => {
  it('PageHeader renders title, description and secondary controls', () => {
    render(<PageHeader title="Task center" description="Live."><button>Filter</button></PageHeader>);
    expect(screen.getByRole('heading', { level: 2, name: 'Task center' })).toBeInTheDocument();
    expect(screen.getByText('Live.')).toBeInTheDocument();
  });

  it('Section labels its content and shows the count', () => {
    render(<Section label="Running" count={2}><p>rows</p></Section>);
    const section = screen.getByRole('region', { name: 'Running' });
    expect(section).toHaveTextContent('2');
    expect(section).toHaveTextContent('rows');
  });

  it('ListRow makes the whole row the link', () => {
    render(<ListGroup label="Chats"><ListRow title="Homelab" meta="2h" to="/chats/1" selected /></ListGroup>);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/chats/1');
    expect(link).toHaveTextContent('Homelab');
    expect(link).toHaveAttribute('data-selected');
  });

  it('EmptyState, KeyValue and Inventory render their content', async () => {
    render(
      <>
        <EmptyState icon={<IconWorld />} title="No browser runs yet">When a chat uses the browser, its steps show up here.</EmptyState>
        <KeyValue items={[{ label: 'Profile', value: 'default' }, { label: 'Workspace', value: '/workspace', mono: true }]} />
        <Inventory groups={[{ key: 'tools', title: 'Worker tools', names: ['terminal', 'read_file'] }]} />
      </>,
    );
    expect(screen.getByText('No browser runs yet')).toBeInTheDocument();
    expect(screen.getByText('/workspace')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Worker tools/ }));
    expect(screen.getByText('read_file')).toBeInTheDocument();
  });

  it('ShortId truncates to 8 characters and keeps the full id available', () => {
    render(<ShortId id="7174984abcdef" label="sha" />);
    expect(screen.getByText('7174984a')).toHaveAttribute('title', '7174984abcdef');
    expect(screen.getByRole('button', { name: 'Copy sha' })).toBeInTheDocument();
  });
});

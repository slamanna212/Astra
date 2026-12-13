import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { LiveTurn } from '../../lib/liveTurn';
import { render } from '../../test/render';
import { ComposerTop } from './ComposerTop';

const turn: LiveTurn = {
  userText: 'go',
  answer: '',
  reasoning: '',
  state: 'running',
  events: [
    { kind: 'tool', data: { event: 'tool.started', name: 'search', arguments: {} } },
    { kind: 'tool', data: { event: 'tool.completed', name: 'search', result: 'ok' } },
    { kind: 'tool', data: { event: 'tool.started', name: 'read_file', arguments: {} } },
  ],
} as LiveTurn;

describe('ComposerTop', () => {
  it('shows the step dock only while running and enabled', () => {
    const view = render(<ComposerTop queued={[]} onUnqueue={vi.fn()} turn={turn} running dock />);
    expect(screen.getByRole('status')).toHaveTextContent(/of 2/);
    view.rerender(<ComposerTop queued={[]} onUnqueue={vi.fn()} turn={turn} running dock={false} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    view.rerender(<ComposerTop queued={[]} onUnqueue={vi.fn()} turn={turn} running={false} dock />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('lists queued messages as removable chips', async () => {
    const onUnqueue = vi.fn();
    render(<ComposerTop queued={[{ id: 'q1', text: 'next thing', createdAt: 1 }]} onUnqueue={onUnqueue} turn={null} running dock />);
    expect(screen.getByText('QUEUED')).toBeInTheDocument();
    expect(screen.getByText('next thing')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Remove queued message'));
    expect(onUnqueue).toHaveBeenCalledWith('q1');
  });
});

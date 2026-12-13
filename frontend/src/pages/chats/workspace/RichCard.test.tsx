import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '../../../test/render';
import type { ToolItem } from '../../../lib/turnBlocks';
import { ResearchPipeline } from '../transcript/ResearchPipeline';
import { WorkspaceCard } from './Workspace';

describe('rich cards', () => {
  it('lists deployments with health, restarts in danger and a degraded count', () => {
    render(
      <WorkspaceCard
        card={{
          kind: 'deployment',
          title: 'Apps',
          rows: [
            { name: 'plex', namespace: 'media', health: 'Healthy', sync: 'Synced', restarts: '0' },
            { name: 'grafana', namespace: 'monitoring', health: 'Degraded', sync: 'OutOfSync', restarts: '3' },
          ],
        }}
        onReference={vi.fn()}
      />,
    );
    expect(screen.getByText('1 degraded')).toBeInTheDocument();
    expect(screen.getByText('3')).toHaveAttribute('data-bad');
    expect(screen.getByText('0')).not.toHaveAttribute('data-bad');
  });

  it('keeps decision answers local until every question is answered', () => {
    const draft = vi.fn();
    render(
      <WorkspaceCard
        card={{ kind: 'decision', title: 'Choices', rows: [{ Question: 'Where?', Options: 'Local|Cloud' }, { Question: 'When?', Options: 'Now|Later' }] }}
        onReference={draft}
      />,
    );
    expect(screen.getByText('needs you')).toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Send answers' });
    fireEvent.click(screen.getByRole('button', { name: 'Local' }));
    expect(screen.getByText('1 of 2 answered')).toBeInTheDocument();
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(JSON.parse(draft.mock.calls[0]![0] as string)).toEqual([
      { question: 'Where?', answer: 'Local' },
      { question: 'When?', answer: 'Later' },
    ]);
  });

  it('shows plan progress: done checked, current ringed, open selectable', () => {
    render(
      <WorkspaceCard
        card={{ kind: 'plan', title: 'Plan', rows: [{ Step: 'A', Status: 'done' }, { Step: 'B', Status: 'in progress' }, { Step: 'C' }] }}
        onReference={vi.fn()}
      />,
    );
    expect(screen.getByRole('img', { name: 'Done' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'In progress' })).toBeInTheDocument();
    expect(screen.getByLabelText('Select row 3')).toBeInTheDocument();
    expect(screen.queryByLabelText('Select row 1')).toBeNull();
  });

  it('summarizes test output as passed, failed and skipped', () => {
    render(
      <WorkspaceCard
        card={{ kind: 'tests', title: 'Test output', rows: [{ Result: 'passed', Count: '40' }, { Result: 'failed', Count: '2' }, { Result: 'skipped', Count: '1' }] }}
        onReference={vi.fn()}
      />,
    );
    expect(screen.getByRole('img', { name: '40 passed, 2 failed, 1 skipped' })).toBeInTheDocument();
  });
});

describe('ResearchPipeline', () => {
  const tool = (name: string, result: unknown): ToolItem => ({
    kind: 'tool', key: name, name, preview: '', status: 'done', duration: 1, arguments: {}, argumentsTruncated: false,
    resultTruncated: false, risk: false, timestamp: null, subagents: [], result: JSON.stringify(result),
  });

  it('reads search, extract and synthesis from tool metrics', () => {
    render(
      <ResearchPipeline
        block={{
          kind: 'activity',
          key: 'r',
          items: [
            tool('web_search', { success: true, metrics: { usable: 4, weak: 1 }, sources: [{ url: 'https://a', provider: 'degoog' }, { url: 'https://b', provider: 'exa' }] }),
            tool('web_extract', { success: true, metrics: { usable: 3, rejected: 1 }, sources: [{ url: 'https://a', provider: 'firecrawl' }] }),
          ],
        }}
      />,
    );
    const pipeline = screen.getByLabelText('Research pipeline');
    expect(within(pipeline).getByText('DeGoog · 4 relevant')).toBeInTheDocument();
    expect(within(pipeline).getByText('Weak, so Exa was added · +1')).toBeInTheDocument();
    expect(within(pipeline).getByText('Firecrawl · 3/4')).toBeInTheDocument();
    expect(within(pipeline).getByText('1 rejected')).toBeInTheDocument();
    expect(within(pipeline).getByText('2 sources')).toBeInTheDocument();
  });

  it('turns an insufficient-evidence result into a failure notice', () => {
    render(
      <ResearchPipeline
        block={{ kind: 'activity', key: 'r', items: [tool('web_search', { success: false, error: 'Insufficient usable evidence; try another source.', metrics: { usable: 0 } })] }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough evidence');
  });

  it('renders nothing for turns without research tools', () => {
    const { container } = render(<ResearchPipeline block={{ kind: 'activity', key: 'r', items: [tool('terminal', {})] }} />);
    expect(container.querySelector('[aria-label="Research pipeline"]')).toBeNull();
  });
});

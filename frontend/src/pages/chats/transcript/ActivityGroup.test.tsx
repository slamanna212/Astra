import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ActivityBlock, ToolItem } from '../../../lib/turnBlocks';
import { render } from '../../../test/render';
import { ActivityGroup } from './ActivityGroup';

function tool(overrides: Partial<ToolItem> & Pick<ToolItem, 'key' | 'name'>): ToolItem {
  return {
    kind: 'tool',
    arguments: null,
    argumentsTruncated: false,
    preview: '',
    status: 'done',
    duration: 0.2,
    result: '',
    resultTruncated: false,
    risk: false,
    timestamp: null,
    subagents: [],
    ...overrides,
  };
}

describe('ActivityGroup', () => {
  it('keeps consecutive terminal calls as separate rows but folds repeated read_file calls into a run', () => {
    const commands = ['ls -la', 'git status', 'npm test'];
    const files = ['src/a.ts', 'src/b.ts', 'src/c.ts'];
    const block: ActivityBlock = {
      kind: 'activity',
      key: 'block-1',
      items: [
        ...commands.map((command, index) => tool({
          key: `cmd-${index}`,
          name: 'terminal',
          arguments: { command },
          preview: command,
        })),
        ...files.map((path, index) => tool({
          key: `read-${index}`,
          name: 'read_file',
          arguments: { path },
          preview: path,
        })),
      ],
    };

    render(
      <ActivityGroup block={block} pendingIsRunning={false} childSessions={[]} mode="standard" latestTurn />,
      { route: '/chats/s1' },
    );

    const commandRows = screen.getAllByRole('button', { name: /terminal/ });
    expect(commandRows).toHaveLength(3);
    commandRows.forEach((row, index) => {
      expect(row).toHaveTextContent(commands[index]!);
      expect(row).not.toHaveTextContent(/×\d+/);
    });

    // read_file calls still collapse into a single run row.
    const readRows = screen.getAllByRole('button', { name: /read_file/ });
    expect(readRows).toHaveLength(1);
    expect(readRows[0]).toHaveTextContent('×3');
    expect(screen.queryByText('src/a.ts')).not.toBeInTheDocument();
  });
});

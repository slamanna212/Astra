import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { render } from '../../../test/render';
import { WorkspaceCard } from './Workspace';

const rows = [
  { Model: 'DS-V4.1-Flash-1214', 'Terminal-Bench 4.1': '61.1', 'SWE-bench Verified': '78.2' },
  { Model: 'DS-V4.1-Flash-1017', 'Terminal-Bench 4.1': '58.4', 'SWE-bench Verified': '76.9' },
  { Model: 'Frontier-A', 'Terminal-Bench 4.1': '64.0', 'SWE-bench Verified': '80.1' },
  { Model: 'Frontier-B', 'Terminal-Bench 4.1': '59.7', 'SWE-bench Verified': '77.4' },
];

it('renders a numeric comparison card as a chart, not range sliders', () => {
  render(
    <WorkspaceCard
      card={{ kind: 'comparison', title: 'DeepSeek-V4.1-Flash-1214 vs 1017 and frontier models (vendor benchmarks)', rows }}
      onReference={vi.fn()}
    />,
  );
  expect(document.querySelector('input[type="range"]')).toBeNull();
  expect(screen.getByRole('button', { name: 'DS-V4.1-Flash-1214 · Terminal-Bench 4.1: 61.1' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /SWE-bench Verified/ })).toBeNull();
  fireEvent.click(screen.getByText('SWE-bench Verified'));
  expect(screen.getByRole('button', { name: 'DS-V4.1-Flash-1214 · SWE-bench Verified: 78.2' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Terminal-Bench 4.1/ })).toBeNull();
});

it('falls back to the table when a comparison has no numeric column', () => {
  render(
    <WorkspaceCard
      card={{
        kind: 'comparison',
        title: 'Tradeoffs',
        rows: [{ Option: 'Alpha', Notes: 'fast' }, { Option: 'Beta', Notes: 'cheap' }],
      }}
      onReference={vi.fn()}
    />,
  );
  expect(document.querySelector('table')).not.toBeNull();
  expect(document.querySelector('input[type="range"]')).toBeNull();
  expect(screen.getByText('Alpha')).toBeInTheDocument();
});

import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { render } from '../../../test/render';
import { WorkspaceCard } from './Workspace';

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('charts one metric at a time, keeps signed values and skips missing ones', () => {
  const reference = vi.fn();
  render(
    <WorkspaceCard
      card={{ kind: 'chart', title: 'Margin', rows: [{ Month: 'Jan', Net: '-4', Gross: '10' }, { Month: 'Feb', Net: '0', Gross: '' }] }}
      onReference={reference}
    />,
  );
  // Net is the first numeric series; Gross waits behind the metric switcher.
  expect(screen.queryByRole('button', { name: 'Jan · Gross: 10' })).toBeNull();
  click('Jan · Net: -4');
  click('Reference selection');
  expect(reference).toHaveBeenCalledWith('Jan · Net: -4');
  fireEvent.click(screen.getByText('Gross'));
  expect(screen.getByRole('button', { name: 'Jan · Gross: 10' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Feb · Gross/ })).toBeNull();
});

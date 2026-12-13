import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { render } from '../../../test/render';
import { Visual } from './Visual';

function show(kind: string, rows: Record<string, string>[]) {
  const reference = vi.fn();
  render(<Visual kind={kind} rows={rows} onReference={reference} />);
  return reference;
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('selects a signed chart point and filters series without inventing missing values', () => {
  const reference = show('chart', [
    { Month: 'Jan', Net: '-4', Gross: '10' },
    { Month: 'Feb', Net: '0', Gross: '' },
  ]);
  expect(screen.queryByRole('button', { name: /Feb · Gross/ })).toBeNull();
  click('Gross');
  expect(screen.queryByRole('button', { name: 'Jan · Gross: 10' })).toBeNull();
  click('Jan · Net: -4');
  click('Reference selection');
  expect(reference).toHaveBeenCalledWith('Jan · Net: -4');
  click('Feb · Net: 0');
});

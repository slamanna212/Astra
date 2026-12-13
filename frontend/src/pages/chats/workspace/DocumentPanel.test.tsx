import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { render } from '../../../test/render';
import { DocumentPanel } from './DocumentPanel';

it('references only the selected draft text on explicit request', () => {
  const reference = vi.fn();
  render(<DocumentPanel title="Report" text="Initial" onReference={reference} />);
  fireEvent.click(screen.getByText('Open as document'));
  const draft = screen.getByLabelText('Draft') as HTMLTextAreaElement;
  fireEvent.change(draft, { target: { value: 'New wording' } });
  expect(reference).not.toHaveBeenCalled();
  draft.focus();
  draft.setSelectionRange(4, 11);
  fireEvent.select(draft);
  fireEvent.click(screen.getByText('Add selection to composer'));
  expect(reference).toHaveBeenCalledWith('wording');
});

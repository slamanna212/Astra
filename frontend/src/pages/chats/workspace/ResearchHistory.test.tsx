import { expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '../../../test/render';
import { ResearchHistory } from './ResearchHistory';

vi.mock('../../../api/client', () => ({
  apiFetch: async (url: string) => url.includes('/research/') ? {
    events: ['a','b'].map((key,i) => ({kind:'artifact.saved', revision:key.repeat(32), path:'report.md', version:i+1, at:i+1})),
    sources: [{id:'S123',url:'https://example.org/'}],
    constraints: ['Under $100'], eliminated: [{option:'Pro',reason:'Cost',source:'S123'}],
  } : {text: url.endsWith('a') ? 'Original' : 'Revised'},
}));

it('compares pinned reports and drafts a scoped follow-up with evidence and exclusions', async () => {
  const draft = vi.fn();
  render(<ResearchHistory task={{id:'papers',title:'Papers',kind:'research',sessions:['s'],items:[],project:'',repo:'',base:'',delivery:'',status:'review',updated:1}} onReference={draft}/>);
  fireEvent.click(await screen.findByText('Compare reports'));
  expect(await screen.findByText(/Original/)).toBeVisible();
  expect(screen.getByText(/Revised/)).toBeVisible();
  expect(draft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Draft follow-up'));
  const text = draft.mock.calls[0]![0];
  for (const value of ['Continue task papers\n','Under $100','S123','Cost','Pro','a'.repeat(32),'b'.repeat(32)]) expect(text).toContain(value);
});

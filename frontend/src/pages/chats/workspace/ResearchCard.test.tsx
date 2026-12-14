import { expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '../../../test/render';
import { WorkspaceCard } from './Workspace';
import { mergeResearch } from './research';
import { projections } from './projection';
it('connects a cited conclusion and capture only within the same turn', () => {
  const source = {kind:'sources', title:'Research', rows:[{url:'https://example.org/a', Stage:'Extracted'}]};
  const id = 'a'.repeat(32);
  const map = projections([{key:'s',card:source},{key:'r',report:id},
    {key:'a',answer:'Use wired power [1](https://example.org/a).'},
    {key:'u',user:'next'},{key:'t',card:source},{key:'f',report:'failed'}],null,null);
  const draft = vi.fn();
  const view = render(<WorkspaceCard card={map.get('s')![0]!} onReference={draft}/>);
  expect(screen.getByText(/Use wired power/)).toBeVisible();
  expect(screen.getByRole('link',{name:'Open report'})).toHaveAttribute('href',`/deliverables?revision=${id}`);
  expect(screen.getByRole('button',{name:'Show evidence for citation 1'})).toBeVisible();
  view.unmount();
  render(<WorkspaceCard card={map.get('t')![0]!} onReference={draft}/>);
  expect(screen.queryByText('Open report')).toBeNull();
  fireEvent.click(screen.getByText('Retry capture'));
  expect(draft).toHaveBeenCalledOnce();
});
it('scopes evidence to an answer even when its card is offscreen', () => {
  const card = { kind: 'sources', title: 'Sources', rows: [{ url: 'https://example.org/a' }] };
  const index = new Map();
  projections(
    [
      { key: 's', card },
      { key: 'a', answer: 'Claim [2](https://example.org/a)' },
      { key: 'u', user: 'next' },
      { key: 'b', answer: 'New answer' },
    ],
    null,
    null,
    index,
  );
  expect(index.get('a')?.rows[0].Citation).toBe('2');
  expect(index.has('b')).toBe(false);
});
it('keeps 500 sources out of chat and finds late evidence by claim', async () => {
  const rows = Array.from({ length: 500 }, (_, i) => ({
    url: `https://example.org/${i}`,
    title: `Paper ${i}`,
    Stage: 'Extracted',
  }));
  const card = mergeResearch(
    [{ kind: 'sources', title: 'Results', rows }],
    'Evidence [3](https://example.org/499).',
  )!;
  expect(card.rows).toHaveLength(500);
  render(<WorkspaceCard card={card} onReference={vi.fn()} />);
  expect(screen.queryByText('Paper 0')).toBeNull();
  fireEvent.click(screen.getByText('View sources'));
  const q = await screen.findByLabelText('Search sources');
  expect(screen.getAllByText(/^Paper /)[0]).toHaveTextContent('Paper 499');
  fireEvent.change(q, { target: { value: 'Evidence' } });
  expect(screen.getByText('Paper 499')).toBeInTheDocument();
  expect(screen.queryByText('Paper 0')).toBeNull();
});

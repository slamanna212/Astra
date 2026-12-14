import { screen } from '@testing-library/react';
import { render } from '../../../test/render';
import { SourcesBody } from './SourcesBody';
import { expect, it } from 'vitest';
import { adaptResearch, mergeResearch } from './research';

const url = 'https://example.org/page';

it('combines search, extraction, failures and manual sources without changing inputs', () => {
  const found = adaptResearch('web_search', { data: { web: [{ url, title: 'Guide', characters: 23 }] } })!;
  const read = adaptResearch('web_extract', { results: [{ url: url + '#intro', content: 'text' }] })!;
  const failed = adaptResearch('web_extract', { success: false, sources: [
    { url: url + '?v=2', error: 'private detail', characters: 50 },
  ] })!;
  const cards = [found, read, failed, { kind: 'sources', title: '', rows: [{ URL: url, Provider: 'exa' }] }];
  const merged = mergeResearch(cards, '')!;
  expect(merged.rows).toMatchObject([
    { url, title: 'Guide', provider: 'exa', Stage: 'Extracted', characters: '4' },
    { url: url + '?v=2', Stage: 'Failed' },
  ]);
  expect(JSON.stringify(merged)).not.toContain('private detail');
  expect(found.rows[0]?.Stage).toBe('Discovered');
});

it('only credits links to matching URLs and associates the local claim, not code or images', () => {
  const found = adaptResearch('web_search', { sources: [{ url }, { url: url + '2' }] })!;
  const answer = `Earlier claim. This changed [7](${url}2).\n\n\`[1](${url})\` ![photo](${url}) [1]`;
  const rows = mergeResearch([found], answer)!.rows;
  expect(rows[0]?.Citation).toBeUndefined();
  expect(rows[1]).toMatchObject({ Citation: '7', Claim: 'This changed 7.', Stage: 'Discovered' });
});

it('drops unsafe links, unrelated cards and untrusted metadata', () => {
  const sources = [null, {}, ...['javascript:alert(1)', '//host', 'https://user:pass@host', 'data:text/plain,x'].map(url => ({ url }))];
  expect(adaptResearch('web_search', { sources })).toBeNull();
  expect(mergeResearch([{ kind: 'table', title: '', rows: [{ url }] }], url)).toBeNull();
  expect(adaptResearch('web_search', { sources: [{ url, title: {}, Citation: '1', token: 'secret' }] })?.rows).toEqual([{ url, Stage: 'Discovered' }]);
});

it('displays citations separately from stages and never renders unsafe links', () => {
  const found = adaptResearch('web_search', { sources: [{ url, title: 'Guide' }] })!;
  const rows = mergeResearch([found], `Prices fell [2](${url}).`)!.rows;
  render(<SourcesBody rows={[...rows, { url: 'javascript:bad' }, { url: url + '2', Stage: 'Failed' }]} selection={{ picked: [], setPicked: () => {} }} />);
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(screen.getByText('Prices fell 2.')).toBeInTheDocument();
  for (const label of ['Found', 'Failed', '2', '–']) expect(screen.getByText(label)).toBeInTheDocument();
});

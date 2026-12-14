import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { render } from '../../../test/render';
import { ReviewBody } from './bodies';

const row = {
  Repo: 'slamanna212/HomelabArgoCD',
  Title: 'chore(hermes): bump Astra',
  Head: 'bump/astra-sha-f62df4b',
  Base: 'main',
  Additions: '1',
  Deletions: '1',
  Files: '1',
  URL: 'https://github.com/slamanna212/HomelabArgoCD/pull/206',
};

it('links an open PR card to an in-place review of that PR', () => {
  render(<ReviewBody rows={[row]} />);
  const href = screen.getByRole('link', { name: 'Review changes' }).getAttribute('href')!;
  const params = new URL(href, 'http://x').searchParams;
  expect(params.get('pr')).toBe('206');
  expect(params.get('head')).toBe('bump/astra-sha-f62df4b');
  expect(params.get('repo')).toBe('slamanna212/HomelabArgoCD');
});

it('leaves a branch-only card as a new-PR review', () => {
  const { URL: _url, ...branch } = row;
  render(<ReviewBody rows={[branch]} />);
  const href = screen.getByRole('link', { name: 'Review changes' }).getAttribute('href')!;
  expect(new URL(href, 'http://x').searchParams.has('pr')).toBe(false);
});

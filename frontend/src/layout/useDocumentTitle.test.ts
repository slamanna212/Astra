import { describe, expect, it } from 'vitest';
import { formatDocumentTitle } from './useDocumentTitle';

describe('formatDocumentTitle', () => {
  it('falls back to the plain title when nothing is live', () => {
    expect(formatDocumentTitle({ running: 0, waiting: 0 })).toBe('Astra');
    expect(formatDocumentTitle({ page: 'Chats', running: 0, waiting: 0 })).toBe('Chats — Astra');
    expect(formatDocumentTitle({ page: '  ', running: 0, waiting: 0 })).toBe('Astra');
    expect(formatDocumentTitle({ page: null, running: 0, waiting: 0, hidden: true })).toBe('Astra');
  });

  it('shows running alone', () => {
    expect(formatDocumentTitle({ page: 'Chats', running: 1, waiting: 0 })).toBe('(1 running) Chats — Astra');
    expect(formatDocumentTitle({ running: 3, waiting: 0 })).toBe('(3 running) Astra');
  });

  it('uses singular / plural for needs you', () => {
    expect(formatDocumentTitle({ page: 'Logs', running: 0, waiting: 1 })).toBe('(1 needs you) Logs — Astra');
    expect(formatDocumentTitle({ page: 'Logs', running: 0, waiting: 2 })).toBe('(2 need you) Logs — Astra');
  });

  it('puts needs you before running', () => {
    expect(formatDocumentTitle({ page: 'Cluster review', running: 1, waiting: 2 })).toBe(
      '(2 need you · 1 running) Cluster review — Astra',
    );
  });

  it('marks a hidden tab only when something needs the user', () => {
    expect(formatDocumentTitle({ page: 'Chats', running: 1, waiting: 1, hidden: true })).toBe(
      '● (1 needs you · 1 running) Chats — Astra',
    );
    expect(formatDocumentTitle({ page: 'Chats', running: 2, waiting: 0, hidden: true })).toBe('(2 running) Chats — Astra');
  });
});

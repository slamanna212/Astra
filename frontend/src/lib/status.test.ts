import { describe, expect, it } from 'vitest';
import { STATUS, isStatusWord, statusKey } from './status';

describe('status map', () => {
  it('uses only the five sanctioned Mantine colours', () => {
    const colours = new Set(Object.values(STATUS).map((def) => def.color));
    expect([...colours].sort()).toEqual(['graphite', 'green', 'red', 'sand', 'teal']);
  });

  it('folds API status words onto the six states', () => {
    expect(statusKey('running')).toBe('running');
    expect(statusKey('Waiting')).toBe('waiting');
    expect(statusKey('login required')).toBe('waiting');
    expect(statusKey('timeout')).toBe('failed');
    expect(statusKey('Healthy')).toBe('completed');
    expect(statusKey('ended')).toBe('cancelled');
    expect(statusKey(null)).toBe('queued');
    expect(statusKey('something new')).toBe('queued');
  });

  it('knows which words carry status', () => {
    expect(isStatusWord('Degraded')).toBe(true);
    expect(isStatusWord('Printer offline')).toBe(false);
  });
});

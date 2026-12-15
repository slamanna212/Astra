import { describe, expect, it } from 'vitest';
import { KNOWN_SOURCES, SOURCE_COLORS, sourceColor } from './sources';
import { STATUS } from './status';

describe('source colours', () => {
  it('gives every known session type its own hue', () => {
    const colours = KNOWN_SOURCES.map(sourceColor);
    expect(new Set(colours).size).toBe(KNOWN_SOURCES.length);
  });

  it('never reuses the running or needs-you status colours', () => {
    const live = [STATUS.running.color, STATUS.waiting.color];
    for (const colour of Object.values(SOURCE_COLORS)) expect(live).not.toContain(colour);
  });

  it('avoids the hues the design language bans or reserves for failure', () => {
    for (const colour of Object.values(SOURCE_COLORS)) {
      expect(['yellow', 'orange', 'grape', 'red', 'cyan', STATUS.failed.color]).not.toContain(colour);
    }
  });

  it('falls back to neutral graphite for an unknown source', () => {
    expect(sourceColor('something-new')).toBe('graphite');
  });
});

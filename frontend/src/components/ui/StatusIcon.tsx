import { IconCheck, IconX } from '@tabler/icons-react';
import type { CSSProperties } from 'react';
import { STATUS, statusKey, type StatusKey } from '../../lib/status';
import classes from './ui.module.css';

/** The leading status glyph of a row (DESIGN.md §3.2): pulse, dot, check, ×, hollow dot or square. */
export function StatusIcon({ status, label }: { status: StatusKey | string; label?: string }) {
  const def = STATUS[statusKey(status)];
  const style = { '--status-color': def.token } as CSSProperties;
  let glyph;
  switch (def.glyph) {
    case 'check':
      glyph = <IconCheck size={14} stroke={2} />;
      break;
    case 'x':
      glyph = <IconX size={14} stroke={2} />;
      break;
    case 'pulse':
      glyph = <span className={`${classes.dot} astraPulse`} />;
      break;
    case 'dot':
      glyph = <span className={classes.dot} />;
      break;
    case 'hollow':
      glyph = <span className={classes.hollow} />;
      break;
    default:
      glyph = <span className={classes.square} />;
  }
  return (
    <span className={classes.statusIcon} style={style} role="img" aria-label={label ?? def.label} data-status={statusKey(status)}>
      {glyph}
    </span>
  );
}

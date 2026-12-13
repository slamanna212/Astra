import { Box, UnstyledButton } from '@mantine/core';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import classes from './ui.module.css';

/** A surface (no border) holding rows split by hairline dividers (DESIGN.md §5). */
export function ListGroup({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <Box className={classes.listGroup} role="list" aria-label={label}>
      {children}
    </Box>
  );
}

/**
 * Row: leading icon · title (600) · meta (dimmed) · trailing slot. ≥ 52px (≥ 56 on phone).
 * With `to` or `onClick` the whole row is the click target. `expanded` renders under the row.
 */
export function ListRow({
  icon,
  title,
  meta,
  trailing,
  to,
  onClick,
  selected,
  dimmed,
  expanded,
  ariaLabel,
  ariaExpanded,
}: {
  icon?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  to?: string;
  onClick?: () => void;
  selected?: boolean;
  /** Cancelled / ended rows: regular weight, dim title. */
  dimmed?: boolean;
  expanded?: ReactNode;
  ariaLabel?: string;
  ariaExpanded?: boolean;
}) {
  const inner = (
    <>
      {icon}
      <div className={classes.rowMain}>
        <div className={classes.rowTitle}>{title}</div>
        {meta && <div className={classes.rowMeta}>{meta}</div>}
      </div>
      {trailing && <div className={classes.rowTrailing}>{trailing}</div>}
    </>
  );
  const common = {
    className: classes.listRow,
    'data-selected': selected || undefined,
    'data-dimmed': dimmed || undefined,
    'aria-label': ariaLabel,
  };
  let row;
  if (to) {
    row = <UnstyledButton component={Link} to={to} {...common} aria-current={selected ? 'true' : undefined}>{inner}</UnstyledButton>;
  } else if (onClick) {
    row = <UnstyledButton onClick={onClick} aria-expanded={ariaExpanded} {...common}>{inner}</UnstyledButton>;
  } else {
    row = <div {...common}>{inner}</div>;
  }
  return (
    <div role="listitem" className={classes.listItem}>
      {row}
      {expanded && <div className={classes.rowExpand}>{expanded}</div>}
    </div>
  );
}

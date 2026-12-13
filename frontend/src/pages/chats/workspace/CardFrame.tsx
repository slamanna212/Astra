import type { Icon } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import classes from './RichCard.module.css';

/**
 * The one frame every rich card shares (DESIGN.md §6.5): a 28px kind tile, title and meta, an
 * optional right-hand slot (status pill, StepProgress, metric switcher), the body, and a footer strip.
 */
export function CardFrame({ icon: KindIcon, tone, title, meta, aside, children, footer, flush, kind }: {
  icon: Icon;
  tone?: 'danger';
  title: ReactNode;
  meta?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Body runs edge to edge (row lists and tables carry their own padding). */
  flush?: boolean;
  kind: string;
}) {
  return (
    <section className={classes.card} data-kind={kind} aria-label={typeof title === 'string' ? title : undefined}>
      <header className={classes.header}>
        <span className={classes.tile} data-tone={tone}><KindIcon size={15} stroke={1.8} /></span>
        <div className={classes.headText}>
          <div className={classes.title}>{title}</div>
          {meta && <div className={classes.meta}>{meta}</div>}
        </div>
        {aside}
      </header>
      <div className={classes.body} data-flush={flush || undefined}>{children}</div>
      {footer && <footer className={classes.footer}>{footer}</footer>}
    </section>
  );
}

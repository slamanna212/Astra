import type { ReactNode } from 'react';
import { PageHeader } from './PageHeader';
import classes from './SplitPage.module.css';

/**
 * List + detail page (DESIGN.md §8), laid out like Artifacts: the page header spans the
 * width, a 300px list column (search on top, rows on one surface) sits beside the detail.
 * On phone it shows the list, or the detail once something is selected.
 */
export function SplitPage({
  title,
  description,
  controls,
  search,
  list,
  listLabel,
  hasSelection,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** Secondary controls on the header's right. */
  controls?: ReactNode;
  /** Pinned above the list (search, filter). */
  search?: ReactNode;
  list: ReactNode;
  listLabel: string;
  hasSelection: boolean;
  children: ReactNode;
}) {
  return (
    <div className={classes.root} data-has-selection={hasSelection || undefined}>
      <div className={classes.head} data-controls={controls ? true : undefined}>
        <PageHeader title={title} description={description}>{controls}</PageHeader>
      </div>
      <div className={classes.split}>
        <aside className={classes.list} aria-label={listLabel}>
          {search && <div className={classes.search}>{search}</div>}
          <div className={classes.scroller}>{list}</div>
        </aside>
        <section className={classes.detail}>{children}</section>
      </div>
    </div>
  );
}

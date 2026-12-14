import type { Selection } from './bodies';
import type { Row } from './cards';
import { sourceUrl } from './research';
import { kilo } from './rowFields';
import classes from './RichCard.module.css';

export function SourcesBody({ rows, selection, indices, active }: { rows: Row[]; selection: Selection; indices?: number[]; active?: string }) {
  return (
    <div className={classes.list} data-picking={selection.picked.length > 0 || undefined}>
      {rows.map((row, position) => {
        const index = indices?.[position] ?? position;
        const url = sourceUrl(row?.url ?? row?.URL ?? row?.Url);
        if (!url) return null;
        const title = row.title || row.Title;
        const provider = row.provider || row.Provider;
        const stage = row.Stage || row.stage;
        const failed = /fail|wall|short|reject|block|error/i.test(stage || '');
        const read = !failed && stage === 'Extracted';
        const label = failed ? 'Failed' : read ? `Read ${kilo(row.characters) || ''}`.trim()
          : stage === 'Discovered' ? 'Found' : 'Listed';
        const citation = typeof row.Citation === 'string' && /^\d{1,3}$/.test(row.Citation) ? row.Citation : undefined;
        return (
          <div
            key={url.href}
            data-active={active === url.href || undefined}
            className={`${classes.row} ${classes.sourceRow}`}
            data-selected={selection.picked.includes(index) || undefined}
            data-source={citation}
          >
            <input type="checkbox" aria-label={`Select source ${index + 1}`} checked={selection.picked.includes(index)}
              onChange={e => selection.setPicked(e.currentTarget.checked ? [...selection.picked,index] : selection.picked.filter(i=>i!==index))} />
            <span className={classes.citeNum} aria-label={citation ? `Cited ${citation}` : 'Not cited'}>
              {citation || '–'}
            </span>
            <div className={classes.rowTitle} style={{ overflowWrap: 'anywhere' }}>
              <a className={classes.link} href={url.href} target="_blank" rel="noreferrer noopener">
                {typeof title === 'string' ? title : url.hostname}
              </a>
              <div className={classes.mono}>{url.host}</div>
              {citation && typeof row.Claim === 'string' && (
                <div style={{ whiteSpace: 'pre-line' }}>{row.Claim}</div>
              )}
              {typeof row.excerpt === 'string' && row.excerpt && (
                <details open={active === url.href || undefined}>
                  <summary>{read ? 'Excerpt' : 'Search snippet'}</summary>
                  {row.excerpt.slice(0, 1200)}
                </details>
              )}
            </div>
            {provider && ['degoog', 'exa', 'firecrawl'].includes(provider) ? (
              <span className={classes.providerTag}>{provider}</span>
            ) : <span />}
            <span className={classes.stage} data-tone={failed ? 'bad' : read ? 'ok' : undefined}>{label}</span>
          </div>
        );
      })}
    </div>
  );
}

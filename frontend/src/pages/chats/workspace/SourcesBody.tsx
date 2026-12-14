import type { Selection } from './bodies';
import type { Row } from './cards';
import { sourceUrl } from './research';
import { kilo } from './rowFields';
import classes from './RichCard.module.css';

export function SourcesBody({ rows, selection }: { rows: Row[]; selection: Selection }) {
  return (
    <div className={classes.list} data-picking={selection.picked.length > 0 || undefined}>
      {rows.map((row, index) => {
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
            key={index}
            className={`${classes.row} ${classes.sourceRow}`}
            data-selected={selection.picked.includes(index) || undefined}
            data-source={citation}
          >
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
                <details>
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

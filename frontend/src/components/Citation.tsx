import { useContext, type ReactNode } from 'react';
import { Anchor } from '@mantine/core';
import styles from './Citation.module.css';

import { CitationScope } from './citationScope';

export function Citation({href,children,title}:{href?:string;children?:ReactNode;title?:string}) {
  const resolve=useContext(CitationScope);
  const match=href && resolve?.(href);
  if(!match) return <Anchor href={href} title={title} target="_blank" rel="noreferrer noopener">{children}</Anchor>;
  return <>{String(children)!==match.label && <Anchor href={href} target="_blank" rel="noreferrer noopener" title={title}>{children}</Anchor>}<button type="button" className={styles.chip} title={href} aria-label={`View source ${match.label}`} onClick={match.open}>{match.label}</button></>;
}

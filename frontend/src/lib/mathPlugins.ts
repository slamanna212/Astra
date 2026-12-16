import type { Pluggable } from 'unified';

/** remark-math + rehype-katex, loaded together: remark-math's micromark extension imports KaTeX
 * itself, so splitting them would not keep KaTeX out of the markdown chunk. */
export interface MathPlugins {
  remark: Pluggable;
  rehype: Pluggable;
}

let loaded: MathPlugins | null = null;
let loading: Promise<MathPlugins> | null = null;

/** The plugins if they have already been fetched (a synchronous first render), else null. */
export function loadedMath(): MathPlugins | null {
  return loaded;
}

export function loadMath(): Promise<MathPlugins> {
  loading ??= Promise.all([
    import('remark-math'),
    import('rehype-katex'),
    import('katex/dist/katex.min.css'),
  ]).then(([remarkMath, rehypeKatex]) => {
    loaded = { remark: remarkMath.default, rehype: rehypeKatex.default };
    return loaded;
  }).catch((error: unknown) => {
    loading = null; // a failed chunk fetch (offline, new deploy) may be retried by a later render
    throw error;
  });
  return loading;
}

/** remark-math only parses `$…$` / `$$…$$`: text without a dollar sign never needs it. */
export function mayContainMath(text: string): boolean {
  return text.includes('$');
}

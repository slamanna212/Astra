import type { Card, Row } from './cards';

// Match runner invocations, not mentions in e.g. echo, grep or a log filename.
const runner = /^(?:\w+=\S+\s+)*(?:(?:uv run|poetry run|npx|pnpm exec)\s+)?(?:\S*\/)?(?:python[\d.]*\s+-m\s+pytest|pytest|vitest|jest|(?:npm|pnpm|yarn)\s+(?:run\s+)?test)(?:\s|$)/;
const pytest = /^(.*?) in \d+(?:\.\d+)?s(?: \(\d+:\d\d:\d\d\))?$/;

function counts(text: string, separator: RegExp, total?: string) {
  const values = new Map<string, string>();
  let sum = 0;
  for (const piece of text.split(separator)) {
    const match = /^(\d+) (passed|failed|skipped|errors?|xfailed|xpassed|todo|warnings?|deselected|rerun)$/.exec(piece);
    if (!match) return null;
    const result = match[2] === 'error' ? 'errors' : match[2]!;
    if (values.has(result)) return null;
    values.set(result, match[1]!);
    sum += Number(match[1]);
  }
  if (!Number.isSafeInteger(sum) || (total !== undefined && sum !== Number(total))) return null;
  for (const extra of ['warning', 'warnings', 'deselected', 'rerun']) values.delete(extra);
  return values.size ? values : null;
}

export function adaptTests(d: Record<string, unknown>, args: unknown): Card | null {
  const command = args && typeof args === 'object' && 'command' in args ? args.command : null;
  if (typeof command !== 'string' || !command.split(/&&|\|\||[;\n]/).some(s => runner.test(s.trim()))) return null;
  if (typeof d.output !== 'string' || d.truncated || d.output.length > 500_000) return null;
  const rows: Row[] = [];
  const Exit = /^-?\d+$/.test(String(d.exit_code)) ? String(d.exit_code) : 'unknown';
  let allowErrors = false;
  let run = 0;
  let pending: 'vitest' | 'jest' | undefined;
  for (const raw of d.output.split(/\r?\n/)) {
    const line = raw.replace(/\x1b\[[\d;]*m/g, '').trim(); // eslint-disable-line no-control-regex
    if (line.length > 8192 || /output truncated|truncated output|no tests ran in/i.test(line)) return null;
    const summary = line.replace(/^=+/, '').replace(/=+$/, '').trim();
    const errors = /^Errors\s+(\d+) errors?$/.exec(summary);
    if (errors) {
      if (!allowErrors || !Number.isSafeInteger(Number(errors[1])) || rows.length >= 100) return null;
      rows.push({ Run: String(run), Suite: 'Unhandled errors', Result: 'errors', Count: errors[1]!, Exit });
      allowErrors = false;
      continue;
    }
    if (summary) allowErrors = false;
    const vitest = /^(Test Files|Tests)\s+(\d.+) \((\d+)\)$/.exec(summary);
    const jest = /^(Test Suites|Tests):\s+(\d.+), (\d+) total$/.exec(summary);
    const js = vitest ?? jest;
    let Suite = 'Tests';
    let values;
    if (js) {
      Suite = js[1]!;
      const format = vitest ? 'vitest' : 'jest';
      // A file/suite summary belongs only to the following test summary.
      if (pending && (pending !== format || Suite !== 'Tests')) return null;
      if (!pending) run++;
      pending = Suite === 'Tests' ? undefined : format;
      allowErrors = !!vitest && !pending;
      values = counts(js[2]!, vitest ? /\s*\|\s*/ : /,\s*/, js[3]);
    } else {
      if (/^(?:Test Files|Test Suites|Tests|Errors)(?::|\s+\d)/.test(summary)) return null;
      if (!/^\d+ (?:passed|failed|skipped|errors?|xfailed|xpassed|deselected)\b/.test(summary)) continue;
      const py = pytest.exec(summary);
      if (!py || pending) return null;
      values = counts(py[1]!, /,\s*/);
      run++;
    }
    if (!values) return null;
    for (const [Result, Count] of values) rows.push({ Run: String(run), Suite, Result, Count, Exit });
    if (rows.length > 100) return null;
  }
  return rows.length && !pending ? { kind: 'tests', title: 'Test output', rows } : null;
}

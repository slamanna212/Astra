import { expect, it } from 'vitest';
import { adapt, csv } from './cards';
const card = { astra_workspace: 1, kind: 'plan', title: 'Work', rows: [{ Step: 'Review' }] };
it('never trusts content alone', () => {
  expect(adapt('terminal', JSON.stringify(card))).toBeNull();
  expect(adapt('present_workspace', JSON.stringify(card))?.rows).toEqual(card.rows);
  expect(adapt('present_workspace', JSON.stringify({ ...card, kind: 'script' }))).toBeNull();
  expect(adapt('present_workspace', '{')).toBeNull();
});
it('unwraps nested MCP payloads and preserves zero', () => {
  const item = adapt(
    'mcp__homelab__get_workload_status',
    JSON.stringify({ result: JSON.stringify({ name: 'example', desired: 1, ready: 0, restarts: 0 }) }),
  );
  expect(item?.rows[0]?.ready).toBe('0');
});
it('protects spreadsheet exports', () => expect(csv([{ x: '=1+1' }])).toContain("'=1+1"));

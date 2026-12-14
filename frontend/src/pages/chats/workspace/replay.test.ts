import { it, expect } from 'vitest';
import { adapt } from './cards';
it('replays sanitized bridge, failed extraction and ambiguous terminal fixtures', () => {
  const result = JSON.stringify({result:JSON.stringify({pvcs:[{name:'sample',capacity:'1Gi'}],total:3})});
  expect(adapt('tool_call',result,{calls:[{name:'mcp__homelab__get_pvc_status'}]})?.title).toContain('partial');
  expect(adapt('web_extract', JSON.stringify({results:[{url:'https://example.org',error:'failed'}]}))?.rows[0]?.Stage).toBe('Failed');
  expect(adapt('terminal',JSON.stringify({output:'previously 9 passed but now unknown'}),{command:'pytest'})).toBeNull();
});

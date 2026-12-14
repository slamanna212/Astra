import { expect, it } from 'vitest';
import { adaptInfrastructure as adapt } from './infrastructure';

it('routes by exact MCP tool and keeps zero readiness visible in a table', () => {
  const data = { name: 'api', namespace: 'demo', kind: 'Deployment', ready: 0, desired: 2, restarts: 0 };
  expect(adapt('mcp__east_lab__get_workload_status', data)).toMatchObject({
    kind: 'table', rows: [{ name: 'api', ready: '0', desired: '2', restarts: '0' }],
  });
  expect(adapt('mcp__homelab__get_workload_status_history', data)).toBeNull();
  expect(adapt('terminal', data)).toBeNull();
});

it('maps firing alerts to incident fields and compares against total_firing, not count', () => {
  const firing = [{ name: 'NodeDown', namespace: 'demo', severity: 'critical', summary: 'Offline', startsAt: '12:00' }];
  const card = adapt('mcp__metrics__get_active_alerts', { firing, count: 1, total_firing: 3 });
  expect(card).toMatchObject({ kind: 'incident', rows: [
    { name: 'NodeDown', severity: 'critical', detail: 'demo · Offline', since: '12:00' },
  ] });
  expect(card?.title).toMatch(/partial: 1 of 3/i);
});

it.each([
  ['get_argocd_apps', 'apps', { name: 'api', sync: 'Synced', health: 'Healthy', revision: 'abc123' }],
  ['get_node_usage', 'nodes', { node: 'worker', cpu: '10m', memory: '2Gi' }],
  ['get_cluster_overview', 'nodes', { name: 'worker', ready: false, kubelet: 'v1.32' }],
  ['get_pvc_status', 'pvcs', { name: 'data', phase: 'Bound', capacity: '2Gi', volume: 'disk' }],
  ['get_longhorn_volumes', 'volumes', { name: 'disk', robustness: 'degraded', replica_count: 0, size: '1024' }],
] as const)('shows only scalar evidence for %s', (tool, key, item) => {
  const card = adapt(`mcp__homelab__${tool}`, { [key]: [{ ...item, secret: 'omit', replicas: {} }] });
  expect(card?.kind).toBe('table');
  expect(card?.title).not.toMatch(/partial/i);
  expect(card?.rows).toEqual([Object.fromEntries(Object.entries(item).map(([k, v]) => [k, String(v)]))]);
});

it('marks server omissions, local limits and explicit partial results', () => {
  const tool = 'mcp__lab__get_argocd_apps';
  const apps = [{ name: 'api', revision: 'abc123' }];
  expect(adapt(tool, { apps, total: 2 })?.title).toMatch(/partial/i);
  expect(adapt(tool, { apps, partial: true })?.title).toMatch(/partial/i);
  const capped = adapt(tool, { apps: Array(101).fill(apps[0]) });
  expect(capped?.rows).toHaveLength(100);
  expect(capped?.title).toMatch(/partial/i);
  expect(adapt(tool, { apps: [null, {}, 'bad'] })).toBeNull();
  expect(adapt(tool, { apps, error: 'failed' })).toBeNull();
});

import type { Card, Row } from './cards';

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function pick(item: Record<string, unknown>, fields: string): Row {
  const row: Row = {};
  for (const key of fields.split(' ')) {
    const value = item[key];
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') {
      row[key] = String(value).slice(0, 1200);
    }
  }
  return row;
}

export function adaptInfrastructure(name: string, data: unknown): Card | null {
  const tool = /^mcp__[\w.-]+?__(\w+)$/.exec(name)?.[1];
  if (!record(data) || data.error) return null;
  const incomplete = data.partial === true || data.truncated === true;
  function card(title: string, items: unknown, fields: string, total?: unknown): Card | null {
    if (!Array.isArray(items)) return null;
    const rows = items.slice(0, 100).filter(record).map((item) => pick(item, fields))
      .filter((row) => row.name || row.node);
    if (!rows.length) return null;
    const expected = Math.max(items.length, typeof total === 'number' ? total : 0);
    const partial = incomplete || rows.length < expected;
    if (partial) title += rows.length < expected ? ` (partial: ${rows.length} of ${expected})` : ' (partial)';
    return { kind: 'table', title, rows };
  }

  switch (tool) {
    case 'get_active_alerts': {
      const alerts = card('Active alerts', data.firing, 'name severity namespace summary startsAt',
        data.total_firing ?? data.count);
      if (!alerts) return null;
      return {
        kind: 'incident',
        title: alerts.title,
        rows: alerts.rows.map(({ name, severity, namespace, summary, startsAt }) => ({
          name: name!, severity: severity ?? '',
          detail: [namespace, summary].filter(Boolean).join(' · '), since: startsAt ?? '',
        })),
      };
    }
    case 'get_workload_status':
      return card('Workload status', [data], 'name namespace kind ready desired available current restarts');
    case 'get_argocd_apps':
      return card('Argo CD applications', data.apps, 'name namespace health sync revision destination', data.total);
    case 'get_node_usage':
      return card('Node usage', data.nodes, 'node cpu memory ts', data.count);
    case 'get_cluster_overview':
      return card('Cluster nodes', data.nodes, 'name ready roles kubelet', data.nodes_total);
    case 'get_pvc_status':
      return card('Persistent volume claims', data.pvcs, 'name namespace phase requested capacity storage_class volume', data.total);
    case 'get_longhorn_volumes':
      return card('Longhorn volumes', data.volumes,
        'name namespace state robustness size used usage node replica_count engine_state engine_node', data.total);
    default:
      return null;
  }
}

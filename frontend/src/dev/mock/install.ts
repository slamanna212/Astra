/**
 * Preview mode (`npm run dev:mock`): answers every `/api` call in the browser from invented data
 * and simulates live turns, so the UI can be reviewed with no backend or Hermes state.
 */
import { handle } from './server';
import { MockEventSource, startSeededTurns } from './stream';

export function installMockApi() {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    let body: unknown = null;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    // A little latency so loading states are visible but brief.
    await new Promise((resolve) => setTimeout(resolve, 120 + Math.random() * 180));
    const res = handle({ method, path: url.pathname, query: url.searchParams, body });
    const empty = res.status === 204 || res.body === undefined;
    return new Response(empty ? null : JSON.stringify(res.body), {
      status: res.status,
      headers: { 'content-type': 'application/json' },
    });
  };
  window.EventSource = MockEventSource as unknown as typeof EventSource;
  startSeededTurns();
  console.info('[astra] Preview mode: /api is answered from src/dev/mock. Nothing reaches a backend.');
}

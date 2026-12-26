import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('recent activity groups records and names links for transactions with the same short hash', async (t) => {
  const server = await createServer({
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => server.close());
  const { default: ActivityFeed } = await server.ssrLoadModule('/src/components/ActivityFeed.jsx');

  // 两条记录的可见短哈希相同，完整哈希用于区分链接。
  const firstHash = `0xabcd${'1'.repeat(56)}7890`;
  const secondHash = `0xabcd${'2'.repeat(56)}7890`;
  const html = renderToStaticMarkup(createElement(ActivityFeed, {
    activities: [
      { type: 'Increment', hash: firstHash, timestamp: '09:00:00', status: 'confirmed' },
      { type: 'Decrement', hash: secondHash, timestamp: '09:01:00', status: 'failed' },
      { type: 'Increment', timestamp: '09:02:00', status: 'unconfirmed' },
    ],
  }));

  const headingId = html.match(/<h3 id="([^"]+)"[^>]*>Recent Activity<\/h3>/)?.[1];
  assert.ok(headingId, 'the activity heading identifies the region');
  assert.ok(html.includes(`role="list" aria-labelledby="${headingId}"`));
  assert.equal((html.match(/role="listitem"/g) ?? []).length, 3);
  assert.equal((html.match(/<a\b/g) ?? []).length, 2);
  assert.ok(html.includes(`aria-label="0xabcd...7890 — Increment transaction ${firstHash} on KiteScan"`));
  assert.ok(html.includes(`aria-label="0xabcd...7890 — Decrement transaction ${secondHash} on KiteScan"`));
  assert.ok(html.includes(`/tx/${firstHash}"`));
  assert.ok(html.includes(`/tx/${secondHash}"`));
  assert.match(html, /Confirmed/);
  assert.match(html, /Reverted/);
  assert.match(html, /Unconfirmed/);
  const empty = renderToStaticMarkup(createElement(ActivityFeed, { activities: [] }));
  assert.match(empty, /No transactions yet in this session/);
  assert.doesNotMatch(empty, /role="listitem"|<a\b/);
});

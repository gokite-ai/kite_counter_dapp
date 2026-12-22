import test from 'node:test';
import assert from 'node:assert/strict';
import { createRevisionGuard, cancelPendingConnection } from './wallet-session.js';

test('cancel releases pending connection and invalidates late completion', async () => {
  const guard = createRevisionGuard();
  const busy = { current: true };
  let removed = 0;
  const listeners = { current: () => removed++ };
  const old = guard.invalidate();
  let finish;
  const pending = new Promise(resolve => { finish = resolve; }).then(() => {
    if (guard.isCurrent(old)) busy.current = false;
  });
  assert.equal(cancelPendingConnection(guard, busy, listeners), true);
  assert.equal(busy.current, false);
  assert.equal(removed, 1);
  assert.equal(listeners.current, null);
  const next = guard.invalidate();
  busy.current = true;
  finish();
  await pending;
  assert.equal(busy.current, true);
  assert.equal(guard.isCurrent(next), true);
});

test('closing an idle or connected dialog preserves revision and listeners', () => {
  const guard = createRevisionGuard();
  const revision = guard.capture();
  const busy = { current: false };
  const cleanup = () => assert.fail('must not remove active listeners');
  const listeners = { current: cleanup };
  assert.equal(cancelPendingConnection(guard, busy, listeners), false);
  assert.equal(guard.isCurrent(revision), true);
  assert.equal(listeners.current, cleanup);
});

test('cancelling twice is a no-op once listeners are cleared', () => {
  const guard = createRevisionGuard();
  const busy = { current: true };
  let removed = 0;
  const listeners = { current: () => removed++ };
  assert.equal(cancelPendingConnection(guard, busy, listeners), true);
  assert.equal(removed, 1);
  assert.equal(listeners.current, null);
  const revision = guard.capture();
  busy.current = true;
  assert.equal(cancelPendingConnection(guard, busy, listeners), false);
  assert.equal(removed, 1);
  assert.equal(busy.current, true);
  assert.equal(guard.isCurrent(revision), true);
});

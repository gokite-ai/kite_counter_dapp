import test from 'node:test';
import assert from 'node:assert/strict';
import { createRevisionGuard, cancelPendingConnection } from './wallet-session.js';

/**
 * Verifies that cancelling an in-flight connection releases the busy flag,
 * removes the active listeners, and invalidates any late completion callback.
 *
 * The pending promise captures the old revision; after cancellation and a new
 * revision is created, resolving the old promise must not clear the busy flag.
 */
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

/**
 * Verifies that cancelling when no connection is pending is a no-op: the
 * current revision remains valid and active listeners are left untouched.
 */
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

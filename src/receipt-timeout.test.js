import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JsonRpcProvider } from 'ethers';
import { createCounterReader } from './counter-chain.js';

const hash = '0x' + 'ab'.repeat(32);
const confirmed = { hash, status: 1 };
const pending = Symbol('still waiting for RPC');

function deferredReceipt() {
  let resolve, reject;
  const promise = new Promise((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}

// Flush promise continuations without advancing the mocked clock or waiting on a stalled RPC.
async function inspect(result) {
  await setImmediate();
  return Promise.race([result, pending]);
}

function fixture(t, replies) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 });
  const calls = [];
  t.mock.method(JsonRpcProvider.prototype, 'getTransactionReceipt', (requested) => {
    calls.push(requested);
    return Promise.resolve(replies.shift());
  });
  const reader = createCounterReader();
  t.after(() => reader.close());
  return { reader, calls };
}

for (const firstPending of [false, true]) {
  const stage = firstPending ? 'after a pending receipt' : 'on the first lookup';
  test(`automatic polling stops at the original 60s deadline when RPC stalls ${stage}`, async (t) => {
    const stalled = deferredReceipt();
    const replies = firstPending ? [null, stalled.promise, confirmed] : [stalled.promise, confirmed];
    const { reader, calls } = fixture(t, replies);
    const result = reader.waitForReceipt(hash);
    await setImmediate();
    if (firstPending) {
      t.mock.timers.tick(3_000);
      await setImmediate();
    }
    const expected = firstPending ? [hash, hash] : [hash];
    assert.deepEqual(calls, expected);
    t.mock.timers.tick(firstPending ? 56_999 : 59_999);
    assert.equal(await inspect(result), pending);
    t.mock.timers.tick(1);
    assert.equal(await inspect(result), null);
    assert.deepEqual(calls, expected);

    assert.equal(await inspect(reader.getReceipt(hash)), confirmed);
    if (firstPending) stalled.reject(new Error('late RPC error'));
    else stalled.resolve({ hash, status: 0 });
    await setImmediate();
    t.mock.timers.tick(60_000);
    assert.equal(await inspect(result), null);
    assert.deepEqual(calls, [...expected, hash]);
  });
}

test('a stalled manual check times out at 10s and allows a fresh check of the same hash', async (t) => {
  const stalled = deferredReceipt();
  const { reader, calls } = fixture(t, [stalled.promise, confirmed]);
  const result = reader.getReceipt(hash);
  t.mock.timers.tick(9_999);
  assert.equal(await inspect(result), pending);
  t.mock.timers.tick(1);
  assert.equal(await inspect(result), null);
  assert.equal(await inspect(reader.getReceipt(hash)), confirmed);
  stalled.resolve({ hash, status: 0 });
  assert.equal(await inspect(result), null);
  assert.deepEqual(calls, [hash, hash]);
});

test('closing a reader during the poll delay prevents another lookup', async (t) => {
  const { reader, calls } = fixture(t, [null, confirmed]);
  const result = reader.waitForReceipt(hash);
  await setImmediate();
  reader.close();
  assert.equal(await inspect(result), null);
  t.mock.timers.tick(60_000);
  assert.equal(await inspect(reader.getReceipt(hash)), null);
  assert.deepEqual(calls, [hash]);
});

for (const method of ['waitForReceipt', 'getReceipt']) {
  test(`close settles a stalled ${method} without waiting for a reply or timeout`, async (t) => {
    const { reader, calls } = fixture(t, [new Promise(() => {})]);
    const result = reader[method](hash);
    await setImmediate();
    reader.close();
    assert.equal(await inspect(result), null);
    t.mock.timers.tick(60_000);
    await setImmediate();
    assert.deepEqual(calls, [hash]);
  });
}

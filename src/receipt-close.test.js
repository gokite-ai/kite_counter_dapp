import test from 'node:test';
import assert from 'node:assert/strict';
import { JsonRpcProvider } from 'ethers';
import { createCounterReader } from './counter-chain.js';

test('closing a reader discards an in-flight receipt', async (t) => {
  let resolveReceipt;
  const hash = '0x' + 'ab'.repeat(32);
  t.mock.method(JsonRpcProvider.prototype, 'getTransactionReceipt', () =>
    new Promise(resolve => { resolveReceipt = resolve; }));
  const reader = createCounterReader();
  const pending = reader.waitForReceipt(hash);
  reader.close();
  resolveReceipt({ hash, status: 1 });
  assert.equal(await pending, null);
});

test('an open reader returns a matching receipt', async (t) => {
  const hash = '0x' + 'ab'.repeat(32);
  const receipt = { hash, status: 1 };
  t.mock.method(JsonRpcProvider.prototype, 'getTransactionReceipt', async () => receipt);
  const reader = createCounterReader();
  try {
    assert.equal(await reader.waitForReceipt(hash), receipt);
  } finally {
    reader.close();
  }
});

test('receipt arriving at or after the polling deadline is discarded', async (t) => {
  let now = 100000;
  t.mock.method(Date, 'now', () => now);
  const hash = '0x' + 'ab'.repeat(32);
  const receipt = { hash, status: 1 };
  for (const elapsed of [59999, 60000, 60001]) {
    now = 100000;
    const mock = t.mock.method(JsonRpcProvider.prototype, 'getTransactionReceipt', async () => {
      now += elapsed;
      return receipt;
    });
    const reader = createCounterReader();
    try {
      assert.equal(await reader.waitForReceipt(hash), elapsed < 60000 ? receipt : null);
    } finally {
      reader.close();
      mock.mock.restore();
    }
  }
});

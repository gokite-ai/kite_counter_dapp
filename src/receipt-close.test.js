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

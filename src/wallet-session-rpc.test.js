import test from 'node:test';
import assert from 'node:assert/strict';
import { getWalletAccess, selectKiteNetwork } from './wallet-session.js';
import { sendCounterTransaction } from './counter-chain.js';

/**
 * Wallet session RPC tests.
 *
 * These tests exercise the wallet access and network selection helpers against
 * a fully local, in-memory provider. No RPC traffic leaves the process:
 * `eth_sendTransaction` is only counted and answered with a synthetic hash so
 * the tests can assert that malformed wallet results never trigger a broadcast.
 *
 * The fixtures also pin down canonical chain quantity handling: chain IDs must
 * be exact, canonical hexadecimal strings (for example `0x940`) and must never
 * be coerced or rounded through JavaScript numbers, which would alias distinct
 * large chain IDs such as `0x20000000000000` and `0x20000000000001`.
 */

const account = '0x' + 'a'.repeat(40);
const kite = '0x940';
const lowerLarge = '0x20000000000000';
const higherLarge = '0x20000000000001';
const malformedNetworks = [2368, ['0x940'], { valueOf: () => 2368 }, 2368n];
const malformedQuantities = ['2368', '2368.0', '+2368', '2.368e3', '0x0940', ' 0x940 ', '0x940\n', '0X940'];

/**
 * Build a local wallet provider fixture that records every requested method.
 *
 * All wallet calls are answered by the returned local object; `eth_sendTransaction`
 * only counts the call and returns a synthetic hash, so nothing is ever broadcast.
 *
 * @param {string[]|object|Map<number, string>} [accounts=[account]] Value returned by `eth_accounts`.
 * @param {unknown} [network=kite] Value returned by `eth_chainId`.
 * @returns {{ provider: { request: (args: { method: string }) => Promise<unknown> }, calls: string[] }}
 *   The fake provider and the ordered list of method names it was asked for.
 */
function wallet(accounts = [account], network = kite) {
  const calls = [];
  const provider = { request: async ({ method }) => {
    calls.push(method);
    if (method === 'eth_accounts') return accounts;
    if (method === 'eth_chainId') return network;
    if (method === 'wallet_switchEthereumChain') return null;
    if (method === 'eth_sendTransaction') return '0x' + 'b'.repeat(64);
    throw new Error('Unexpected local wallet method: ' + method);
  } };
  return { provider, calls };
}

// Non-string chain IDs must be rejected outright instead of being coerced to a number.
test('wallet access rejects non-string chain IDs without coercion', async () => {
  for (const network of malformedNetworks) {
    const { provider, calls } = wallet([account], network);
    assert.equal(await getWalletAccess(provider, kite), null);
    assert.deepEqual(calls, ['eth_accounts', 'eth_chainId']);
  }
});

// Only canonical hex quantities (no leading zeros, signs, whitespace, or exponents) are accepted.
test('wallet access rejects non-canonical hexadecimal chain quantities', async () => {
  for (const network of malformedQuantities) {
    assert.equal(await getWalletAccess(wallet([account], network).provider, kite), null, network);
  }
});

// Array-like objects and Maps must not be mistaken for a real accounts array.
test('wallet access requires an actual accounts array', async () => {
  for (const accounts of [{ 0: account }, { 0: account, length: 1 }, new Map([[0, account]])]) {
    assert.equal(await getWalletAccess(wallet(accounts).provider, kite), null);
  }
});

// Large chain IDs must be compared exactly rather than through lossy floating point.
test('distinct large chain IDs never alias through floating point', async () => {
  assert.equal(await getWalletAccess(wallet([account], higherLarge).provider, lowerLarge), null);
  assert.equal(await getWalletAccess(wallet([account], lowerLarge).provider, higherLarge), null);
});

// After switching, the reported chain ID must be canonical and exactly match the target.
test('network selection rejects malformed or inexact post-switch results', async () => {
  for (const network of [...malformedNetworks, ...malformedQuantities]) {
    const { provider, calls } = wallet([account], network);
    await assert.rejects(selectKiteNetwork(provider, { chainId: kite }), /not selected/);
    assert.deepEqual(calls, ['wallet_switchEthereumChain', 'eth_chainId']);
  }
  await assert.rejects(selectKiteNetwork(wallet([account], higherLarge).provider, { chainId: lowerLarge }), /not selected/);
});

// Valid canonical quantities still resolve accounts (case-insensitively) and preserve provider errors.
test('canonical chain quantities preserve wallet access and provider errors', async () => {
  for (const chainId of [kite, higherLarge, '0x0']) {
    assert.equal(await getWalletAccess(wallet([account.toUpperCase()], chainId).provider, chainId), account);
  }
  assert.equal(await getWalletAccess(wallet([account], '0xaBcD').provider, '0xabcd'), account);
  const selected = wallet();
  await selectKiteNetwork(selected.provider, { chainId: kite });
  assert.deepEqual(selected.calls, ['wallet_switchEthereumChain', 'eth_chainId']);
  assert.equal(await getWalletAccess(wallet([], kite).provider, kite), null);
  assert.equal(await getWalletAccess(wallet(['not-an-account'], kite).provider, kite), null);
  assert.equal(await getWalletAccess(wallet([account], '0x1').provider, kite), null);
  const failure = new Error('fixture-only provider unavailable');
  await assert.rejects(getWalletAccess({ request: async () => { throw failure; } }, kite), error => error === failure);
});

// Malformed wallet access results must abort counter writes before any transaction is sent.
test('counter writes do not submit after malformed wallet access results', async () => {
  for (const [accounts, network] of [[{ 0: account }, kite], [[account], 2368], [[account], '2368'], [[account], ['0x940']]]) {
    const { provider, calls } = wallet(accounts, network);
    await assert.rejects(sendCounterTransaction({ provider, account, isActive: () => true }, 'increment'), /Wallet account or network changed/);
    assert.deepEqual(calls, ['eth_accounts', 'eth_chainId']);
    assert.ok(!calls.includes('eth_sendTransaction'));
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { getWalletAccess, selectKiteNetwork } from './wallet-session.js';
import { sendCounterTransaction } from './counter-chain.js';

const account = '0x' + 'a'.repeat(40);
const kite = '0x940';
const lowerLarge = '0x20000000000000';
const higherLarge = '0x20000000000001';
const malformedNetworks = [2368, ['0x940'], { valueOf: () => 2368 }, 2368n];
const malformedQuantities = ['2368', '2368.0', '+2368', '2.368e3', '0x0940', ' 0x940 ', '0x940\n', '0X940'];

// 所有钱包调用均由本地对象响应，eth_sendTransaction只计数并返回合成hash，绝不广播。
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

test('wallet access rejects non-string chain IDs without coercion', async () => {
  for (const network of malformedNetworks) {
    const { provider, calls } = wallet([account], network);
    assert.equal(await getWalletAccess(provider, kite), null);
    assert.deepEqual(calls, ['eth_accounts', 'eth_chainId']);
  }
});

test('wallet access rejects non-canonical hexadecimal chain quantities', async () => {
  for (const network of malformedQuantities) {
    assert.equal(await getWalletAccess(wallet([account], network).provider, kite), null, network);
  }
});

test('wallet access requires an actual accounts array', async () => {
  for (const accounts of [{ 0: account }, { 0: account, length: 1 }, new Map([[0, account]])]) {
    assert.equal(await getWalletAccess(wallet(accounts).provider, kite), null);
  }
});

test('distinct large chain IDs never alias through floating point', async () => {
  assert.equal(await getWalletAccess(wallet([account], higherLarge).provider, lowerLarge), null);
  assert.equal(await getWalletAccess(wallet([account], lowerLarge).provider, higherLarge), null);
});

test('network selection rejects malformed or inexact post-switch results', async () => {
  for (const network of [...malformedNetworks, ...malformedQuantities]) {
    const { provider, calls } = wallet([account], network);
    await assert.rejects(selectKiteNetwork(provider, { chainId: kite }), /not selected/);
    assert.deepEqual(calls, ['wallet_switchEthereumChain', 'eth_chainId']);
  }
  await assert.rejects(selectKiteNetwork(wallet([account], higherLarge).provider, { chainId: lowerLarge }), /not selected/);
});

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

test('counter writes do not submit after malformed wallet access results', async () => {
  for (const [accounts, network] of [[{ 0: account }, kite], [[account], 2368], [[account], '2368'], [[account], ['0x940']]]) {
    const { provider, calls } = wallet(accounts, network);
    await assert.rejects(sendCounterTransaction({ provider, account, isActive: () => true }, 'increment'), /Wallet account or network changed/);
    assert.deepEqual(calls, ['eth_accounts', 'eth_chainId']);
    assert.ok(!calls.includes('eth_sendTransaction'));
  }
});

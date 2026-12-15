import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRevisionGuard, findSavedWallet, getAnnouncedWallet, getWalletAccess,
  getWalletPreference, saveWalletPreference, selectKiteNetwork,
} from './wallet-session.js';

const params = { chainId: '0x940' };

test('session revisions invalidate stale asynchronous results', () => {
  const guard = createRevisionGuard();
  const previous = guard.capture();
  assert.equal(guard.isCurrent(previous), true);
  guard.invalidate();
  assert.equal(guard.isCurrent(previous), false);
});

test('adding a chain is followed by switching and verification', async () => {
  const calls = [];
  const wallet = { request: async ({ method }) => {
    calls.push(method);
    if (method === 'wallet_switchEthereumChain' && calls.length === 1) {
      throw { code: 4902 };
    }
    if (method === 'eth_chainId') return '0x940';
  }};
  await selectKiteNetwork(wallet, params);
  assert.deepEqual(calls, ['wallet_switchEthereumChain', 'wallet_addEthereumChain', 'wallet_switchEthereumChain', 'eth_chainId']);
});

test('rejects a wallet still on the wrong chain', async () => {
  const wallet = { request: async ({ method }) => method === 'eth_chainId' ? '0x1' : undefined };
  await assert.rejects(selectKiteNetwork(wallet, params), /not selected/);
});

test('propagates user rejection without attempting chain addition', async () => {
  const calls = [];
  const wallet = { request: async ({ method }) => { calls.push(method); throw { code: 4001 }; } };
  await assert.rejects(selectKiteNetwork(wallet, params));
  assert.deepEqual(calls, ['wallet_switchEthereumChain']);
});

test('validates announcements and restores only an unambiguous wallet identity', () => {
  const provider = { request() {} };
  const info = { uuid: 'first-load', name: 'Example Wallet', rdns: 'app.example' };
  assert.equal(getAnnouncedWallet({ provider }), null);
  assert.equal(getAnnouncedWallet({ info, provider: {} }), null);

  const wallet = getAnnouncedWallet({ info, provider });
  const reloaded = getAnnouncedWallet({ info: { ...info, uuid: 'after-reload' }, provider });
  const preference = { key: wallet.key };
  assert.equal(findSavedWallet([reloaded], preference), reloaded);
  assert.equal(findSavedWallet([wallet, reloaded], preference), null);
  assert.equal(findSavedWallet([{ key: 'legacy' }], preference), null);
});

test('restoring wallet access uses only silent calls for the selected account and chain', async () => {
  const address = '0x' + '1'.repeat(40);
  const calls = [];
  const provider = { request: async ({ method }) => {
    calls.push(method);
    return method === 'eth_accounts' ? [address] : params.chainId;
  }};
  assert.equal(await getWalletAccess(provider, params.chainId), address);
  assert.deepEqual(calls, ['eth_accounts', 'eth_chainId']);
  assert.equal(await getWalletAccess(provider, '0x1'), null);
  provider.request = async ({ method }) => method === 'eth_accounts' ? [] : params.chainId;
  assert.equal(await getWalletAccess(provider, params.chainId), null);
});

test('blocked storage and invalid saved values leave the wallet disconnected', () => {
  assert.equal(getWalletPreference(() => ({ getItem: () => '{invalid' })), null);
  const blocked = () => { throw new Error('storage unavailable'); };
  assert.equal(getWalletPreference(blocked), null);
  assert.doesNotThrow(() => saveWalletPreference(blocked, null));
});

test('wallet artwork accepts embedded images and ignores remote or invalid sources', () => {
  const provider = { request() {} };
  const walletWithIcon = (icon) => getAnnouncedWallet({
    info: { uuid: 'wallet-id', name: 'Example Wallet', rdns: 'app.example', icon },
    provider,
  });

  for (const icon of ['data:image/png;base64,AA==', 'data:image/svg+xml,%3Csvg%2F%3E']) {
    assert.equal(walletWithIcon(icon).icon, icon);
  }
  for (const icon of ['https://example.com/wallet.png', 'javascript:alert(1)', 'data:text/html;base64,AA==',
    'data:image/png;base64,' + 'A'.repeat(128 * 1024), undefined]) {
    assert.equal(walletWithIcon(icon).icon, null);
  }
});

test('canceling during network addition prevents further wallet requests', async () => {
  const guard = createRevisionGuard();
  const revision = guard.capture();
  const calls = [];
  let finishAdd;
  let enteredAdd;
  const adding = new Promise(resolve => { enteredAdd = resolve; });
  const wallet = { request: async ({ method }) => {
    calls.push(method);
    if (method === 'wallet_switchEthereumChain') throw { code: 4902 };
    if (method === 'wallet_addEthereumChain') {
      enteredAdd();
      await new Promise(resolve => { finishAdd = resolve; });
    }
  }};
  const pending = selectKiteNetwork(wallet, params, () => guard.isCurrent(revision));
  await adding;
  guard.invalidate();
  finishAdd();
  await pending;
  assert.deepEqual(calls, ['wallet_switchEthereumChain', 'wallet_addEthereumChain']);
});

test('canceling during a switch prevents chain verification or addition', async () => {
  for (const missing of [false, true]) {
    const guard = createRevisionGuard();
    const revision = guard.capture();
    const calls = [];
    let finishSwitch;
    const wallet = { request: async ({ method }) => {
      calls.push(method);
      await new Promise(resolve => { finishSwitch = resolve; });
      if (missing) throw { code: 4902 };
    }};
    const pending = selectKiteNetwork(wallet, params, () => guard.isCurrent(revision));
    guard.invalidate();
    finishSwitch();
    await pending;
    assert.deepEqual(calls, ['wallet_switchEthereumChain']);
  }
});

test('network selection rejects non-hexadecimal chain responses', async () => {
  for (const selected of [2368, '2368', ' 0x940 ', ['0x940']]) {
    const wallet = { request: async ({ method }) => method === 'eth_chainId' ? selected : undefined };
    await assert.rejects(selectKiteNetwork(wallet, { chainId: '0x940' }), /not selected/);
  }
});

test('silent restoration rejects malformed chain quantities', async () => {
  const address = '0x' + '1'.repeat(40);
  for (const network of [2368, '2368', ['0x940'], '0x0940', ' 0x940 ']) {
    const provider = { request: async ({ method }) => method === 'eth_accounts' ? [address] : network };
    assert.equal(await getWalletAccess(provider, params.chainId), null);
  }
});

test('active connection switches for malformed chain responses but not valid Kite quantities', async () => {
  const { ensureKiteNetwork } = await import('./wallet-session.js');
  for (const initial of ['0x940', 2368, '2368', ['0x940'], '0x0940', '0x1']) {
    const calls = [];
    const provider = { request: async ({ method }) => {
      calls.push(method);
      if (method === 'eth_chainId') return calls.length === 1 ? initial : '0x940';
    }};
    await ensureKiteNetwork(provider, params);
    assert.deepEqual(calls, initial === '0x940' ? ['eth_chainId'] :
      ['eth_chainId', 'wallet_switchEthereumChain', 'eth_chainId']);
  }
});

test('canceling the initial chain query prevents network selection', async () => {
  const { ensureKiteNetwork } = await import('./wallet-session.js');
  const guard = createRevisionGuard();
  const revision = guard.capture();
  const calls = [];
  let resolveChain;
  const provider = { request: ({ method }) => {
    calls.push(method);
    return new Promise(resolve => { resolveChain = resolve; });
  }};
  const pending = ensureKiteNetwork(provider, params, () => guard.isCurrent(revision));
  guard.invalidate();
  resolveChain('0x1');
  await pending;
  assert.deepEqual(calls, ['eth_chainId']);
});

test('chain quantities reject an uppercase prefix', async () => {
  const wallet = { request: async ({ method }) => method === 'eth_chainId' ? '0X940' : undefined };
  await assert.rejects(selectKiteNetwork(wallet, params), /not selected/);
});

test('chain quantities reject trailing line terminators', async () => {
  for (const suffix of ['\n', '\r', '\r\n', '\u2028', '\u2029']) {
    const wallet = { request: async ({ method }) => method === 'eth_chainId' ? params.chainId + suffix : undefined };
    await assert.rejects(selectKiteNetwork(wallet, params), /not selected/);
  }
});

test('canceling during final chain verification ignores the stale wrong-chain result', async () => {
  const guard = createRevisionGuard();
  const revision = guard.capture();
  let entered, finish;
  const verifying = new Promise(resolve => { entered = resolve; });
  const calls = [];
  const wallet = { request: async ({ method }) => {
    calls.push(method);
    if (method === 'eth_chainId') {
      entered();
      return new Promise(resolve => { finish = resolve; });
    }
  }};
  const pending = selectKiteNetwork(wallet, params, () => guard.isCurrent(revision));
  await verifying;
  guard.invalidate();
  finish('0x1');
  await pending;
  assert.deepEqual(calls, ['wallet_switchEthereumChain', 'eth_chainId']);
});

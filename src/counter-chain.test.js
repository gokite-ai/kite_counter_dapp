import test from 'node:test';
import assert from 'node:assert/strict';
import { id } from 'ethers';
import { counterAddress, sendCounterTransaction } from './counter-chain.js';

const account = '0x' + '1'.repeat(40);
const otherAccount = '0x' + '2'.repeat(40);
const hash = '0x' + 'ab'.repeat(32);
const chainId = '0x940';

function mockSession({
  accounts = [account], network = chainId, active = () => true,
  transactionHash = hash, sendError, accessError,
} = {}) {
  const requests = [];
  const provider = {
    async request(request) {
      requests.push(request);
      switch (request.method) {
        case 'eth_accounts':
          if (accessError) throw accessError;
          return accounts;
        case 'eth_chainId': return network;
        case 'eth_sendTransaction':
          if (sendError) throw sendError;
          return transactionHash;
        default: throw new Error('Unexpected RPC method: ' + request.method);
      }
    },
  };
  return {
    session: { provider, account, isActive: active },
    requests,
    sends: () => requests.filter(request => request.method === 'eth_sendTransaction'),
  };
}

for (const action of ['increment', 'decrement']) {
  test(action + ' sends exactly one zero-value transaction to the Kite counter', async () => {
    const { session, requests, sends } = mockSession();
    assert.equal(await sendCounterTransaction(session, action), hash);
    assert.deepEqual(requests.slice(0, 2).map(request => request.method), ['eth_accounts', 'eth_chainId']);
    assert.deepEqual(sends(), [{
      method: 'eth_sendTransaction',
      params: [{
        from: account,
        to: counterAddress,
        chainId,
        data: id(action + '()').slice(0, 10),
        value: '0x0',
      }],
    }]);
    assert.equal(requests.length, 3);
  });
}

for (const [name, options] of [
  ['changed account', { accounts: [otherAccount, account] }],
  ['missing account', { accounts: [] }],
  ['wrong chain', { network: '0x1' }],
  ['inactive session', { active: () => false }],
]) {
  test(name + ' prevents transaction submission', async () => {
    const { session, sends } = mockSession(options);
    await assert.rejects(sendCounterTransaction(session, 'increment'), /account or network changed/);
    assert.equal(sends().length, 0);
  });
}

test('session invalidated during asynchronous account verification cannot send', async () => {
  let active = true;
  let resolveAccounts;
  const { session, sends } = mockSession({ active: () => active });
  const request = session.provider.request;
  session.provider.request = (params) => params.method === 'eth_accounts'
    ? new Promise(resolve => { resolveAccounts = resolve; })
    : request(params);
  const pending = sendCounterTransaction(session, 'increment');
  active = false;
  resolveAccounts([account]);
  await assert.rejects(pending, /account or network changed/);
  assert.equal(sends().length, 0);
});

test('account lookup failure is propagated without a transaction request', async () => {
  const error = new Error('wallet disconnected');
  const { session, sends } = mockSession({ accessError: error });
  await assert.rejects(sendCounterTransaction(session, 'increment'), err => err === error);
  assert.equal(sends().length, 0);
});

test('wallet rejection is propagated without retrying the transaction', async () => {
  const error = Object.assign(new Error('User rejected request'), { code: 4001 });
  const { session, sends } = mockSession({ sendError: error });
  await assert.rejects(sendCounterTransaction(session, 'increment'), err => err === error);
  assert.equal(sends().length, 1);
});

for (const [name, transactionHash] of [
  ['short hash', '0x1234'],
  ['non-hex hash', '0x' + 'zz'.repeat(32)],
  ['null hash', null],
]) {
  test(name + ' is rejected without resubmitting the transaction', async () => {
    const { session, sends } = mockSession({ transactionHash });
    await assert.rejects(sendCounterTransaction(session, 'decrement'), /did not return a transaction hash/);
    assert.equal(sends().length, 1);
  });
}

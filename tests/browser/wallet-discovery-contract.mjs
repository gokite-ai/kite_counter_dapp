// Playwright CLI callback; start the real app at 127.0.0.1:5200 first.
// 公告、扩展与只读RPC全部为本地夹具；实际App、钱包Hook和弹窗不替换。
async (page) => {
  const origin = 'http://127.0.0.1:5200';
  const results = [];
  const pageErrors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== 'https://rpc-testnet.gokite.ai') return route.abort();
    const payload = route.request().postDataJSON();
    const answer = query => {
      const values = {
        eth_chainId: '0x940', eth_blockNumber: '0x1',
        eth_call: '0x' + '0'.repeat(64),
      };
      if (!Object.hasOwn(values, query.method)) throw new Error('Unexpected fixture RPC: ' + query.method);
      return { jsonrpc: '2.0', id: query.id, result: values[query.method] };
    };
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(answer) : answer(payload) });
  });
  await page.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5200') return;
    const config = JSON.parse(new URL(location.href).searchParams.get('fixture') || '{}');
    localStorage.clear();
    sessionStorage.clear();
    const names = { one: 'Wallet One', two: 'Wallet Two', legacy: 'Legacy Fixture', late: 'Late Wallet' };
    const digits = { one: '1', two: '2', legacy: '3', late: '4' };
    const uuids = {
      one: '11111111-1111-4111-8111-111111111111', two: '22222222-2222-4222-8222-222222222222',
      legacy: '33333333-3333-4333-8333-333333333333', late: '44444444-4444-4444-8444-444444444444',
    };
    const calls = Object.fromEntries(Object.keys(names).map(key => [key, []]));
    const addresses = Object.fromEntries(Object.entries(digits).map(([key, digit]) => [key, '0x' + digit.repeat(40)]));
    const providers = Object.fromEntries(Object.keys(names).map(key => [key, {
      on() {}, removeListener() {},
      async request({ method }) {
        calls[key].push(method);
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [addresses[key]];
        if (method === 'eth_chainId') return '0x940';
        throw new Error('Wallet signing, sends and other requests are outside this regression');
      },
    }]));
    window.__walletDiscoveryCalls = calls;
    window.__announceWallet = (key, overrides = {}) => {
      const info = Object.freeze({
        uuid: uuids[key], name: names[key], rdns: `com.example.wallet${key}`,
        icon: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E',
        ...overrides,
      });
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
        detail: Object.freeze({ info, provider: providers[key] }),
      }));
    };
    window.addEventListener('eip6963:requestProvider', () => {
      for (const item of config.announcements || []) {
        const { provider, ...overrides } = typeof item === 'string' ? { provider: item } : item;
        window.__announceWallet(provider, overrides);
      }
    });
    Object.defineProperty(window, 'ethereum', {
      configurable: true, writable: true, value: config.legacy ? providers[config.legacy] : undefined,
    });
    window.__exposeLegacyWallet = () => {
      window.ethereum = providers.legacy;
      window.dispatchEvent(new Event('ethereum#initialized'));
    };
    if (config.saved) localStorage.setItem('kite-counter.wallet', JSON.stringify({
      key: config.saved.key, account: addresses[config.saved.wallet],
    }));
  });
  const check = (value, message) => { if (!value) throw new Error(message); };
  const calls = () => page.evaluate(() => window.__walletDiscoveryCalls);
  const option = name => page.locator('.wallet-options').getByRole('button', { name, exact: true });
  async function open(config) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(origin + '/?fixture=' + encodeURIComponent(JSON.stringify(config)));
    await page.getByRole('heading', { name: 'Counter', exact: true }).waitFor();
  }
  async function picker() {
    await page.getByRole('button', { name: 'Connect wallet', exact: true }).click();
  }
  async function connected(name) {
    await page.getByRole('button', { name: 'Connected wallet', exact: true }).waitFor();
    if (!(await page.locator('.wallet-dialog').evaluate(dialog => dialog.open))) {
      await page.getByRole('button', { name: 'Connected wallet', exact: true }).click();
    }
    await page.getByText(name + ' connected', { exact: true }).waitFor();
  }
  async function onlyUsed(key, prompted) {
    const observed = await calls();
    for (const [provider, methods] of Object.entries(observed)) {
      if (provider !== key) check(methods.length === 0, 'a different provider received wallet requests');
    }
    check(observed[key].includes('eth_accounts') && observed[key].includes('eth_chainId'), 'selected provider was not verified');
    check(observed[key].includes('eth_requestAccounts') === prompted, 'wallet prompt policy changed');
    check(observed[key].every(method => ['eth_requestAccounts', 'eth_accounts', 'eth_chainId'].includes(method)), 'unexpected signing or write request');
  }
  async function scenario(name, run) {
    try {
      await run();
      results.push({ name, passed: true, calls: await calls() });
    } catch (error) {
      results.push({ name, passed: false, error: String(error) });
    } finally {
      await page.goto('about:blank');
    }
  }
  await scenario('selecting the second announced wallet uses only its provider', async () => {
    await open({ legacy: 'one', announcements: ['one', 'two'] });
    await picker();
    await option('Wallet One').waitFor();
    await option('Wallet Two').click();
    await connected('Wallet Two');
    await onlyUsed('two', true);
  });
  await scenario('reannouncements deduplicate provider identities and retain a later distinct wallet', async () => {
    await open({ announcements: ['one', 'two'] });
    await picker();
    await option('Wallet Two').waitFor();
    await page.evaluate(() => {
      window.__announceWallet('one');
      window.__announceWallet('one', { uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
      window.__announceWallet('late');
    });
    // 后发的新钱包出现，说明前面的公告状态也已按顺序处理完成。
    await option('Late Wallet').waitFor();
    check(await page.locator('.wallet-option').count() === 3, 'wallet provider was duplicated or lost');
    check(await option('Wallet One').count() === 1, 'same provider with a new announcement UUID was duplicated');
    check(Object.values(await calls()).every(methods => methods.length === 0), 'discovery prompted or queried a wallet');
  });
  await scenario('legacy browser wallet remains available when no provider announces', async () => {
    await open({ legacy: 'legacy' });
    await picker();
    await option('Browser wallet').click();
    await connected('Browser wallet');
    await onlyUsed('legacy', true);
  });
  await scenario('successful discovery takes precedence over an unrelated legacy injection', async () => {
    await open({ legacy: 'legacy', announcements: ['one'] });
    await picker();
    await option('Wallet One').waitFor();
    check(await option('Browser wallet').count() === 0, 'legacy injection overrode successful discovery');
    await option('Wallet One').click();
    await connected('Wallet One');
    await onlyUsed('one', true);
  });
  await scenario('late legacy initialization can silently restore the saved wallet', async () => {
    await open({ saved: { key: 'legacy', wallet: 'legacy' } });
    await picker();
    await page.getByText('No browser wallets detected', { exact: true }).waitFor();
    await page.evaluate(() => window.__exposeLegacyWallet());
    await connected('Browser wallet');
    await onlyUsed('legacy', false);
  });
  await scenario('saved announced identity restores silently despite a new per-page UUID', async () => {
    await open({
      announcements: [{ provider: 'one', uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }],
      saved: { key: 'eip6963:com.example.walletone', wallet: 'one' },
    });
    await connected('Wallet One');
    await onlyUsed('one', false);
  });
  await scenario('ambiguous saved identities remain disconnected without querying either provider', async () => {
    await open({
      announcements: [{ provider: 'one', rdns: 'com.example.shared' }, { provider: 'two', rdns: 'com.example.shared' }],
      saved: { key: 'eip6963:com.example.shared', wallet: 'one' },
    });
    // 跨过实际Hook的250ms恢复等待，不把尚未执行的恢复误判为拒绝。
    await page.waitForTimeout(500);
    check(await page.getByRole('button', { name: 'Connected wallet', exact: true }).count() === 0, 'ambiguous identity restored automatically');
    await picker();
    await option('Wallet Two').waitFor();
    check(await page.locator('.wallet-option').count() === 2, 'ambiguous identities must remain individually selectable');
    check(Object.values(await calls()).every(methods => methods.length === 0), 'ambiguous restore contacted a wallet');
  });
  return {
    tests: results.length, results, passed: results.filter(result => result.passed).length,
    failed: results.filter(result => !result.passed).length, pageErrors,
    actualAppAndWalletHookAndDialog: true, fixturesOnly: true, realWalletRPCOrPayment: false,
  };
}

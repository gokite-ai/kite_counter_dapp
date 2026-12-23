// Playwright CLI callback; requires a local Vite server at port 5188.
// 使用真实App与EIP-1193提交路径，只替换钱包响应和网络数据，不广播交易。
async (page) => {
  page.setDefaultTimeout(5000);
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:5188') return route.continue();
    if (url.origin !== 'https://rpc-testnet.gokite.ai') return route.abort();
    const payload = route.request().postDataJSON();
    const answer = query => {
      const values = { eth_chainId: '0x940', eth_blockNumber: '0x1', eth_call: '0x' + '0'.repeat(63) + '7', eth_getTransactionReceipt: null };
      if (!(query.method in values)) throw new Error('Unexpected public RPC: ' + query.method);
      return { jsonrpc: '2.0', id: query.id, result: values[query.method] };
    };
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(answer) : answer(payload) });
  });
  await page.addInitScript(() => {
    if (location.protocol === 'about:') return;
    localStorage.clear();
    sessionStorage.clear();
    window.__counterMode = 'connect';
    window.__counterWalletCalls = [];
    // 普通对象充当扩展接口，不使用密钥、签名器或真实钱包会话。
    const provider = {
      on() {},
      removeListener() {},
      async request({ method }) {
        window.__counterWalletCalls.push(method);
        const mode = window.__counterMode;
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') {
          if (mode === 'preflight-getter') {
            throw { get message() { throw new Error('Unreadable wallet message'); } };
          }
          if (mode === 'preflight-object') throw { message: { detail: 'lookup failure' } };
          if (mode === 'preflight') throw new Error('synthetic lookup failure');
          return ['0x' + '1'.repeat(40)];
        }
        if (method === 'eth_chainId') return '0x940';
        if (method !== 'eth_sendTransaction') throw new Error('Unexpected wallet method: ' + method);
        if (mode === 'missing') return null;
        if (mode === 'malformed') return '0x1234';
        if (mode === 'transport') throw new Error('synthetic transport timeout');
        if (mode === 'rejected') throw Object.assign(new Error('synthetic rejection'), { code: 4001 });
        if (mode === 'rejected-getter') {
          throw { code: 4001, get message() { throw new Error('Unexpected rejection message access'); } };
        }
        if (mode === 'valid') return '0x' + 'ab'.repeat(32);
        throw new Error('Unexpected submission mode');
      },
    };
    Object.defineProperty(window, 'ethereum', { configurable: true, value: provider });
  });
  const increment = () => page.getByRole('button', { name: '+1', exact: true });
  const sends = () => page.evaluate(() => window.__counterWalletCalls.filter(method => method === 'eth_sendTransaction').length);
  const fallback = 'The wallet could not submit the transaction. Check its activity before retrying.';
  const results = [];
  for (const mode of ['missing', 'malformed', 'transport', 'rejected', 'rejected-getter', 'preflight', 'preflight-object', 'preflight-getter', 'valid']) {
    try {
      await page.goto('http://127.0.0.1:5188/');
      await page.getByRole('button', { name: 'Connect wallet', exact: true }).click();
      await page.getByRole('button', { name: 'Browser wallet', exact: true }).click();
      await page.getByRole('button', { name: 'Done', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await page.evaluate(value => { window.__counterMode = value; }, mode);
      await increment().click();
      if (mode === 'valid') {
        await page.getByText('Broadcast · waiting for confirmation', { exact: true }).waitFor();
      } else {
        await page.getByRole('alert').waitFor();
      }
      const before = await sends();
      const enabled = await increment().isEnabled();
      const decrementEnabled = await page.getByRole('button', { name: '−1', exact: true }).isEnabled();
      const acknowledge = page.getByRole('button', { name: 'I checked my wallet · continue', exact: true });
      const acknowledgementVisible = await acknowledge.count() === 1;
      const missingHashControls = await page.getByRole('button', { name: 'Check status', exact: true }).count() === 0 &&
        await page.getByRole('button', { name: 'Copy hash', exact: true }).count() === 0 &&
        await page.locator('a[href*="/tx/"]').count() === 0;
      let passed;
      if (['missing', 'malformed', 'transport'].includes(mode)) {
        // 原页面第二次点击会产生第二次请求；修复后只能经明确人工确认解锁。
        if (enabled) {
          await increment().click();
          await page.waitForFunction(() => window.__counterWalletCalls.filter(method => method === 'eth_sendTransaction').length === 2);
        }
        const beforeAcknowledgement = await sends();
        let recovered = false;
        if (acknowledgementVisible) {
          await acknowledge.click();
          recovered = await increment().isEnabled();
          await increment().click();
          await page.waitForFunction(() => window.__counterWalletCalls.filter(method => method === 'eth_sendTransaction').length === 2);
        }
        passed = before === 1 && !enabled && !decrementEnabled && acknowledgementVisible && missingHashControls && beforeAcknowledgement === 1 && recovered && await sends() === 2;
      } else if (mode === 'valid') {
        passed = before === 1 && !enabled && !decrementEnabled && !acknowledgementVisible &&
          await page.locator('a[href="https://testnet.kitescan.ai/tx/' + '0x' + 'ab'.repeat(32) + '"]').count() === 1;
      } else if (mode === 'rejected-getter' || mode === 'preflight-getter') {
        const rejected = mode === 'rejected-getter';
        const message = await page.getByRole('alert').textContent();
        await page.evaluate(() => { window.__counterMode = 'valid'; });
        await increment().click();
        await page.getByText('Broadcast · waiting for confirmation', { exact: true }).waitFor();
        passed = message === (rejected ? 'Transaction rejected in the wallet.' : fallback) &&
          enabled && decrementEnabled && !acknowledgementVisible && missingHashControls &&
          before === (rejected ? 1 : 0) && await sends() === before + 1;
      } else {
        const expected = {
          rejected: 'Transaction rejected in the wallet.',
          preflight: 'synthetic lookup failure',
          'preflight-object': fallback,
        };
        const message = await page.getByRole('alert').textContent();
        passed = message === expected[mode] && before === (mode === 'rejected' ? 1 : 0) && enabled && decrementEnabled && !acknowledgementVisible && missingHashControls;
      }
      results.push({ mode, passed, before, enabled, decrementEnabled, acknowledgementVisible, missingHashControls, after: await sends() });
    } catch (error) {
      results.push({ mode, passed: false, error: String(error) });
    } finally {
      await page.goto('about:blank');
    }
  }
  const failed = results.filter(row => !row.passed).map(row => row.mode);
  return { passed: failed.length === 0, total: results.length, failed, results, fixtureOnly: true };
}

// Playwright CLI callback, with a local Vite server on port 5195.
// 使用真实App、钱包连接与Ethers读取路径；扩展和RPC响应均为本地夹具，不广播交易。
async (page) => {
  page.setDefaultTimeout(6000);
  const origin = 'http://127.0.0.1:5195';
  const results = [];
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  let rpc = { value: '0', fail: false, lastRead: 0 };
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== 'https://rpc-testnet.gokite.ai') return route.abort();
    const payload = route.request().postDataJSON();
    const answer = query => {
      const envelope = { jsonrpc: '2.0', id: query.id };
      if (query.method === 'eth_call') {
        rpc.lastRead = Date.now();
        if (rpc.fail) return { ...envelope, error: { code: -32000, message: 'synthetic counter read failure' } };
        return { ...envelope, result: '0x' + BigInt(rpc.value).toString(16).padStart(64, '0') };
      }
      const values = { eth_chainId: '0x940', eth_blockNumber: '0x1', eth_getTransactionReceipt: null };
      if (!Object.hasOwn(values, query.method)) throw new Error('Unexpected fixture RPC method: ' + query.method);
      return { ...envelope, result: values[query.method] };
    };
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(answer) : answer(payload) });
  });
  await page.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5195') return;
    localStorage.clear();
    sessionStorage.clear();
    window.__counterZeroRequests = [];
    const provider = {
      on() {},
      removeListener() {},
      async request({ method, params }) {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return ['0x' + '1'.repeat(40)];
        if (method === 'eth_chainId') return '0x940';
        if (method !== 'eth_sendTransaction') throw new Error('Unexpected fixture wallet method: ' + method);
        window.__counterZeroRequests.push(params[0]);
        return '0x' + 'ab'.repeat(32);
      },
    };
    Object.defineProperty(window, 'ethereum', { configurable: true, value: provider });
  });
  const plus = () => page.getByRole('button', { name: '+1', exact: true });
  const minus = () => page.getByRole('button', { name: '−1', exact: true });
  const value = () => page.locator('section[aria-labelledby="counter-heading"] > p[aria-live="polite"]');
  const requests = () => page.evaluate(() => window.__counterZeroRequests);
  const check = (passed, message) => { if (!passed) throw new Error(message); };
  async function connect() {
    await page.getByRole('button', { name: 'Connect wallet', exact: true }).click();
    await page.getByRole('button', { name: 'Browser wallet', exact: true }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
  }
  async function open(initial, fail = false) {
    rpc = { value: initial, fail, lastRead: 0 };
    await page.goto(origin);
    if (fail) await page.getByRole('alert').waitFor();
    else await page.waitForFunction(expected => document.querySelector('section > p[aria-live="polite"]')?.textContent === expected, initial);
    await connect();
  }
  async function sync(next, fail = false) {
    // 保留Ethers既有250ms读取缓存，跨过本次观察的缓存窗口再显式Sync。
    await page.waitForFunction(deadline => Date.now() >= deadline, rpc.lastRead + 300);
    rpc.value = next;
    rpc.fail = fail;
    await page.getByRole('button', { name: 'Sync', exact: true }).click();
    if (fail) await page.getByRole('alert').waitFor();
    else await page.waitForFunction(expected => document.querySelector('section > p[aria-live="polite"]')?.textContent === expected, next);
  }
  async function scenario(name, run) {
    try {
      await run();
      results.push({ name, passed: true, sends: (await requests()).length });
    } catch (error) {
      results.push({ name, passed: false, error: String(error), sends: (await requests()).length });
    } finally {
      await page.goto('about:blank');
    }
  }
  await scenario('known zero blocks a decrement wallet prompt', async () => {
    await open('0');
    const disabled = await minus().isDisabled();
    if (!disabled) {
      await minus().click();
      await page.waitForFunction(() => window.__counterZeroRequests.length === 1);
    }
    check(disabled && (await requests()).length === 0, 'a last read of zero still allows a decrement submission');
    check(await plus().isEnabled(), 'zero must not disable increment');
    check(await page.getByText('Last read was zero. Increment or sync before decrementing.', { exact: true }).isVisible(), 'disabled decrement needs a visible explanation');
  });
  await scenario('increment from zero retains its existing pending lock', async () => {
    await open('0');
    await plus().click();
    await page.getByText('Broadcast · waiting for confirmation', { exact: true }).waitFor();
    const sent = await requests();
    check(sent.length === 1 && sent[0].data === '0xd09de08a', 'increment calldata or request count changed');
    check(await plus().isDisabled() && await minus().isDisabled(), 'broadcast must keep both actions locked');
  });
  await scenario('positive count permits one ordinary decrement', async () => {
    await open('1');
    check(await minus().isEnabled(), 'positive count must permit decrement');
    await minus().click();
    await page.getByText('Broadcast · waiting for confirmation', { exact: true }).waitFor();
    const sent = await requests();
    check(sent.length === 1 && sent[0].data === '0x2baeceb7', 'decrement calldata or request count changed');
    check(await plus().isDisabled() && await minus().isDisabled(), 'decrement broadcast must preserve the existing lock');
  });
  await scenario('sync from positive to zero disables only decrement', async () => {
    await open('1');
    await sync('0');
    check(await minus().isDisabled() && await plus().isEnabled(), 'new zero snapshot did not update the decrement state');
    check((await requests()).length === 0, 'sync must not prompt a transaction');
  });
  await scenario('sync from zero to a large uint256 restores decrement exactly', async () => {
    await open('0');
    const large = '1208925819614629174706177';
    await sync(large);
    check(await value().textContent() === large, 'counter display lost integer precision');
    check(await minus().isEnabled() && await plus().isEnabled(), 'positive refreshed snapshot did not restore actions');
    check(await page.locator('#counter-zero-help').count() === 0, 'zero explanation survived a positive refresh');
  });
  await scenario('failed sync retains the zero snapshot and its decrement state', async () => {
    await open('0');
    await sync('0', true);
    check(await value().textContent() === '0', 'failed sync discarded the last successful value');
    check(await minus().isDisabled() && await plus().isEnabled(), 'failed sync incorrectly permitted decrement from the retained zero');
  });
  await scenario('unknown initial read preserves the existing write policy', async () => {
    await open('0', true);
    check(await value().textContent() === 'Unavailable', 'fixture must have no successful numeric read');
    check(await plus().isEnabled() && await minus().isEnabled(), 'unknown must not be coerced to zero');
    check(await page.locator('#counter-zero-help').count() === 0 && (await requests()).length === 0, 'unknown read gained a zero warning or a transaction');
  });
  return { tests: results.length, passed: results.filter(row => row.passed).length, results, pageErrors, fixtureOnly: true, actualAppAndWalletAndEthersPaths: true, realWalletOrRPCOrPayment: false };
}

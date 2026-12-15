// 只控制RPC传输，运行真实App、Ethers reader及React状态；不注入钱包或替换组件。
async (page) => {
  const origin = 'http://127.0.0.1:5223';
  const results = [], pageErrors = [], unexpectedMethods = [], unexpectedExternal = [];
  const pending = [];
  let readCalls = 0, blockedFontStylesheets = 0;
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  const count = page.locator('section > p[aria-live="polite"]');
  const sync = page.getByRole('button', {name: /^(Sync|Syncing…)$/});
  const errorMessage = 'Could not read the counter. Try syncing again.';
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const readonly = async () => {
    check(await page.getByRole('button', {name: '+1', exact: true}).isDisabled(), 'Increment requires a wallet');
    check(await page.getByRole('button', {name: '−1', exact: true}).isDisabled(), 'Decrement requires a wallet');
    check(await page.getByRole('button', {name: 'Connect wallet', exact: true}).isVisible(), 'No wallet session is established');
  };
  const step = async (name, run) => {
    try { await run(); await readonly(); results.push({name, passed: true}); }
    catch (error) { results.push({name, passed: false, error: String(error)}); throw error; }
  };
  // 每次读取都等浏览器实际发出eth_call，再由用例显式释放；不用固定睡眠猜测请求完成。
  const waitForRead = async previous => {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (readCalls > previous && pending.length) return;
      await page.waitForTimeout(25);
    }
    throw new Error('Expected a held local counter read');
  };
  const release = async value => {
    check(pending.length > 0, 'No held read to resolve');
    const requests = pending.splice(0);
    for (const {route, payload} of requests) {
      const reply = query => query.method === 'eth_call'
        ? value === null
          ? {jsonrpc: '2.0', id: query.id, error: {code: -32000, message: 'Local read fixture unavailable'}}
          : {jsonrpc: '2.0', id: query.id, result: `0x${value.toString(16).padStart(64, '0')}`}
        : {jsonrpc: '2.0', id: query.id, result: '0x940'};
      await route.fulfill({json: Array.isArray(payload) ? payload.map(reply) : reply(payload)});
    }
  };
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    // 上游CSS会导入Google字体；离线测试明确拦截该样式表，不把它当RPC或放行外网。
    if (url.origin === 'https://fonts.googleapis.com' && route.request().resourceType() === 'stylesheet') {
      blockedFontStylesheets++; return route.fulfill({contentType: 'text/css', body: ''});
    }
    if (url.origin !== 'https://rpc-testnet.gokite.ai') {
      unexpectedExternal.push(url.origin); return route.abort();
    }
    const payload = route.request().postDataJSON();
    const queries = Array.isArray(payload) ? payload : [payload];
    for (const query of queries) {
      if (!['eth_chainId', 'eth_call'].includes(query.method)) {
        unexpectedMethods.push(query.method); return route.abort();
      }
    }
    if (queries.some(query => query.method === 'eth_call')) {
      readCalls += queries.filter(query => query.method === 'eth_call').length;
      pending.push({route, payload});
      return;
    }
    const replies = queries.map(query => ({jsonrpc: '2.0', id: query.id, result: '0x940'}));
    return route.fulfill({json: Array.isArray(payload) ? replies : replies[0]});
  });
  await page.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5223') return;
    localStorage.clear(); sessionStorage.clear();
  });
  let lastSuccessfulTime;
  try {
    await page.setViewportSize({width: 1024, height: 900});
    await page.goto(origin);
    await waitForRead(0);
    await step('initial pending read exposes loading without a timestamp', async () => {
      check(await count.textContent() === 'Loading…', 'Initial value must be loading');
      check(await sync.isDisabled(), 'Sync must remain disabled while reading');
      check(await page.locator('section time').count() === 0, 'No successful read time yet');
      check(await page.getByRole('alert').count() === 0, 'Pending read is not a failure');
    });
    await release(null);
    await page.getByRole('alert').filter({hasText: errorMessage}).waitFor();
    await step('initial read failure is unavailable and can be retried', async () => {
      check(await count.textContent() === 'Unavailable', 'Failure cannot invent a count');
      check(await page.locator('section time').count() === 0, 'Failure cannot invent a timestamp');
      check(await sync.isEnabled(), 'Retry must be enabled after failure');
    });
    let before = readCalls;
    await sync.click(); await waitForRead(before); await release(3n);
    await page.waitForFunction(() => document.querySelector('section > p[aria-live="polite"]')?.textContent === '3');
    await step('retry success supplies the value and successful read timestamp', async () => {
      check(await page.getByRole('alert').count() === 0 && await sync.isEnabled(), 'Recovery clears the error');
      lastSuccessfulTime = await page.locator('section time').getAttribute('dateTime');
      check(Number.isFinite(Date.parse(lastSuccessfulTime)), 'Successful read has a valid timestamp');
    });
    before = readCalls; await sync.click(); await waitForRead(before);
    await step('pending refresh retains the last successful value and time', async () => {
      check(await count.textContent() === '3' && await sync.isDisabled(), 'Pending refresh keeps the displayed value');
      check(await page.locator('section time').getAttribute('dateTime') === lastSuccessfulTime, 'Pending refresh cannot advance successful read time');
    });
    await release(null);
    await page.getByRole('alert').filter({hasText: errorMessage}).waitFor();
    await step('failed refresh retains value and time alongside the error', async () => {
      check(await count.textContent() === '3' && await sync.isEnabled(), 'Failed refresh retains the last value and permits retry');
      check(await page.locator('section time').getAttribute('dateTime') === lastSuccessfulTime, 'Failed refresh cannot advance successful read time');
      await page.screenshot({path: 'output/playwright/counter-readonly-failure.png'});
    });
    before = readCalls; await sync.click(); await waitForRead(before);
    await step('retry clears the old error while keeping the successful snapshot', async () => {
      check(await page.getByRole('alert').count() === 0 && await sync.isDisabled(), 'Retry clears only the old read error');
      check(await count.textContent() === '3' && await page.locator('section time').getAttribute('dateTime') === lastSuccessfulTime, 'Retry retains the successful snapshot');
    });
    // 真实读取耗时可能不足1毫秒；只等墙钟越过旧时间，不修改应用Date或依赖固定延迟。
    await page.waitForFunction(previous => Date.now() > Date.parse(previous), lastSuccessfulTime);
    await release(0n);
    await page.waitForFunction(() => document.querySelector('section > p[aria-live="polite"]')?.textContent === '0');
    await step('successful zero read replaces the snapshot and advances its time', async () => {
      const next = await page.locator('section time').getAttribute('dateTime');
      check(Date.parse(next) > Date.parse(lastSuccessfulTime), 'A successful read advances its time');
      check(await page.getByRole('alert').count() === 0 && await sync.isEnabled(), 'Successful zero is available');
      await page.screenshot({path: 'output/playwright/counter-readonly-recovered.png'});
    });
  } catch (error) {
    if (!results.some(result => !result.passed)) results.push({name: 'fixture transport or navigation', passed: false, error: String(error)});
  } finally {
    await page.goto('about:blank');
  }
  return {results, tests: 7, passed: results.filter(result => result.passed).length, failed: results.filter(result => !result.passed).length,
    pageErrors, unexpectedMethods, unexpectedExternal, actualAppAndCounterReader: true, productionModulesReplaced: false,
    realWalletRPCOrPayment: false, responseBodiesLocallyFulfilled: true, readCalls, blockedFontStylesheets};
}

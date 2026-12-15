// Playwright CLI callback. Run the real Vite app at 127.0.0.1:5212 first.
// 通过真实App连接和记录流程生成活动；钱包及只读RPC由本地夹具响应，不签名或广播。
async (page) => {
  const origin = 'http://127.0.0.1:5212';
  const results = [];
  const samples = [];
  const pageErrors = [];
  let receiptStatus = '0x1';
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== 'https://rpc-testnet.gokite.ai') return route.abort();
    const payload = route.request().postDataJSON();
    const answer = query => {
      const envelope = { jsonrpc: '2.0', id: query.id };
      if (query.method === 'eth_getTransactionReceipt') {
        return { ...envelope, result: {
          transactionHash: query.params[0], transactionIndex: '0x0',
          blockHash: `0x${'cd'.repeat(32)}`, blockNumber: '0x1',
          from: `0x${'1'.repeat(40)}`, to: '0x67924334CAC5f87ce009FF0568E01930a74A1aEA',
          cumulativeGasUsed: '0x5208', gasUsed: '0x5208', effectiveGasPrice: '0x1',
          logs: [], logsBloom: `0x${'00'.repeat(256)}`, status: receiptStatus, type: '0x0',
        } };
      }
      const values = {
        eth_call: `0x${'3'.padStart(64, '0')}`,
        eth_chainId: '0x940', eth_blockNumber: '0x1',
      };
      if (!Object.hasOwn(values, query.method)) throw new Error(`Unexpected fixture RPC method: ${query.method}`);
      return { ...envelope, result: values[query.method] };
    };
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(answer) : answer(payload) });
  });
  await page.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5212') return;
    localStorage.clear();
    sessionStorage.clear();
    window.__activityLayoutSends = [];
    const provider = {
      on() {}, removeListener() {},
      async request({ method, params }) {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [`0x${'1'.repeat(40)}`];
        if (method === 'eth_chainId') return '0x940';
        if (method !== 'eth_sendTransaction') throw new Error(`Unexpected fixture wallet method: ${method}`);
        window.__activityLayoutSends.push(params[0]);
        return `0x${String(window.__activityLayoutSends.length).padStart(64, '0')}`;
      },
    };
    Object.defineProperty(window, 'ethereum', { configurable: true, value: provider });
  });
  const check = (value, message) => { if (!value) throw new Error(message); };
  const sends = () => page.evaluate(() => window.__activityLayoutSends);
  for (const width of [320, 375, 1024]) {
    for (const state of ['empty', 'filled']) {
      try {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(origin);
        await page.waitForFunction(() => document.querySelector('section > p[aria-live="polite"]')?.textContent === '3');
        await page.getByRole('button', { name: 'Connect wallet', exact: true }).click();
        await page.getByRole('button', { name: 'Browser wallet', exact: true }).click();
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        let feed = page.getByText('No transactions yet in this session', { exact: true });
        await feed.waitFor();
        if (state === 'filled') {
          receiptStatus = '0x1';
          await page.getByRole('button', { name: '+1', exact: true }).click();
          await page.getByRole('heading', { name: 'Recent Activity', exact: true }).waitFor();
          feed = page.getByRole('heading', { name: 'Recent Activity', exact: true }).locator('..').locator('..');
          await feed.getByText('Confirmed', { exact: true }).waitFor();
          receiptStatus = '0x0';
          await page.getByRole('button', { name: '−1', exact: true }).click();
          await feed.getByText('Reverted', { exact: true }).waitFor();
          check(await feed.getByRole('link').count() === 2, 'the actual activity flow must retain both synthetic outcomes');
        }
        const measured = await feed.evaluate(element => {
          const main = element.closest('main');
          const box = main.getBoundingClientRect();
          const style = getComputedStyle(main);
          const bounds = node => {
            const rect = node.getBoundingClientRect();
            return { x: rect.x, right: rect.right, width: rect.width, height: rect.height,
              clientWidth: node.clientWidth, scrollWidth: node.scrollWidth };
          };
          return {
            contentLeft: box.left + parseFloat(style.paddingLeft),
            contentRight: box.right - parseFloat(style.paddingRight),
            feed: bounds(element),
            rows: [...element.querySelectorAll('.space-y-2 > div')].map(bounds),
            links: [...element.querySelectorAll('a')].map(link => ({
              ...bounds(link), href: link.href, target: link.target, rel: link.rel,
            })),
          };
        });
        samples.push({ width, state, ...measured });
        check(measured.feed.x >= measured.contentLeft - 1 && measured.feed.right <= measured.contentRight + 1,
          `${state} feed exceeds the ${width}px content area: right=${measured.feed.right}, limit=${measured.contentRight}`);
        check(measured.feed.scrollWidth <= measured.feed.clientWidth + 1, `${state} feed content overflows at ${width}`);
        for (const row of measured.rows) check(row.scrollWidth <= row.clientWidth + 1, `activity row overflows at ${width}`);
        for (const link of measured.links) {
          check(link.x >= measured.feed.x && link.right <= measured.feed.right + 1, `activity link is clipped at ${width}`);
          check(link.href.startsWith('https://testnet.kitescan.ai/tx/') && link.target === '_blank' && link.rel.includes('noreferrer'),
            'existing KiteScan link semantics changed');
        }
        const requests = await sends();
        check(requests.length === (state === 'filled' ? 2 : 0), 'unexpected simulated transaction count');
        results.push({ width, state, passed: true, simulatedSends: requests.length });
      } catch (error) {
        results.push({ width, state, passed: false, error: String(error) });
      } finally {
        await page.goto('about:blank');
      }
    }
  }
  return {
    results, samples, pageErrors,
    passed: results.filter(result => result.passed).length,
    failed: results.filter(result => !result.passed).length,
    actualAppAndActivityAndWalletAndEthersPaths: true,
    componentOrStylesReplaced: false,
    fixturesOnly: true,
    realWalletRPCSigningOrPayment: false,
  };
}

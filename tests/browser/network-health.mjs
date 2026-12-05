// Playwright CLI callback. Local Vite port5193; simulated fetch replies only.
// 真实React Hook挂载、重渲染和卸载；虚拟时钟避免实际等待八秒超时。
async (page) => {
  page.setDefaultTimeout(5000);
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === 'http://127.0.0.1:5193' ? route.continue() : route.abort();
  });
  await page.clock.install({ time: new Date('2026-12-05T00:00:00Z') });
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.__healthCalls = [];
    window.fetch = (url, options) => {
      if (!/^https:\/\/health-[ab]\.invalid$/.test(String(url))) return originalFetch(url, options);
      const call = { url: String(url), options, aborted: false, ignoreAbort: false };
      window.__healthCalls.push(call);
      return new Promise((resolve, reject) => {
        call.reply = (body = { jsonrpc: '2.0', id: 1, result: '0x10' }, status = 200) => {
          resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
        };
        options.signal.addEventListener('abort', () => {
          call.aborted = true;
          if (!call.ignoreAbort) reject(new DOMException('Fixture aborted', 'AbortError'));
        }, { once: true });
      });
    };
  });
  const results = [];
  const state = () => page.locator('#health').textContent().then(JSON.parse);
  const calls = () => page.evaluate(() => window.__healthCalls.length);
  const turn = () => page.evaluate(() => new Promise(resolve => window.queueMicrotask(() => window.queueMicrotask(resolve))));
  const reply = async (index, body, status) => {
    await page.evaluate(({ index, body, status }) => window.__healthCalls[index].reply(body, status), { index, body, status });
    await turn();
  };
  for (const name of ['shape', 'unobserved', 'responsive', 'http-error', 'rpc-error', 'malformed', 'degraded', 'timeout', 'endpoint-change', 'overlap', 'unmount']) {
    try {
      await page.goto('http://127.0.0.1:5193/tests/browser/network-health-fixture.html');
      await page.waitForFunction(() => window.__healthObservations?.length > 0);
      let passed = false;
      const initial = await state();
      const count = await calls();
      if (name === 'shape') {
        passed = ['optimal', 'degraded', 'offline'].includes(initial.status) && typeof initial.latencyMs === 'number' && typeof initial.lastChecked === 'number';
      } else if (name === 'unobserved') {
        passed = count === 1 && initial.status !== 'optimal' && initial.lastChecked === 0;
      } else if (name === 'unmount') {
        await page.evaluate(() => window.__unmountHealth());
        await page.clock.runFor(16000);
        passed = await calls() === count && await page.evaluate(() => window.__healthCalls.every(call => call.aborted));
      } else if (count !== 1) {
        // 原实现未发出任何RPC；这是一条业务反例，不是浏览器夹具错误。
        passed = false;
      } else if (name === 'responsive') {
        await reply(0);
        await page.waitForFunction(() => window.__healthObservations.at(-1).lastChecked > 0);
        const current = await state();
        const request = await page.evaluate(() => ({ url: window.__healthCalls[0].url, method: window.__healthCalls[0].options.method, body: JSON.parse(window.__healthCalls[0].options.body) }));
        passed = current.status === 'optimal' && request.url === 'https://health-a.invalid' && request.method === 'POST' && request.body.method === 'eth_blockNumber' && request.body.jsonrpc === '2.0' && request.body.id === 1;
      } else if (['http-error', 'rpc-error', 'malformed'].includes(name)) {
        const variants = name === 'malformed'
          ? ['not-json', { jsonrpc: '2.0', id: 2, result: '0x10' }, { jsonrpc: '2.0', id: 1, result: '0x01' }, { jsonrpc: '2.0', id: 1, result: 17 }, { jsonrpc: '2.0', id: 1, error: null, result: '0x10' }]
          : name === 'rpc-error' ? [{ jsonrpc: '2.0', id: 1, error: { code: -32603 } }] : [undefined];
        passed = true;
        for (const [index, body] of variants.entries()) {
          if (index > 0) await page.clock.runFor(1000);
          const previousChecked = (await state()).lastChecked;
          await reply(index, body, name === 'http-error' ? 503 : 200);
          await page.waitForFunction(previous => window.__healthObservations.at(-1).lastChecked > previous, previousChecked);
          await turn();
          passed &&= (await state()).status === 'offline';
        }
      } else if (name === 'degraded') {
        await page.clock.runFor(400);
        await reply(0);
        await page.waitForFunction(() => window.__healthObservations.at(-1).lastChecked > 0);
        const current = await state();
        passed = current.status === 'degraded' && current.latencyMs >= 350;
      } else if (name === 'timeout') {
        await page.clock.runFor(8001);
        await turn();
        const current = await state();
        passed = current.status === 'offline' && current.lastChecked > 0 && await page.evaluate(() => window.__healthCalls[0].aborted);
      } else if (name === 'endpoint-change') {
        await page.evaluate(() => { window.__healthCalls[0].ignoreAbort = true; window.__renderHealth('https://health-b.invalid'); });
        await page.waitForFunction(() => window.__healthCalls.length === 2);
        const reset = await state();
        await reply(1);
        await page.waitForFunction(() => window.__healthObservations.at(-1).lastChecked > 0);
        const current = await state();
        await page.clock.runFor(400);
        await reply(0, { jsonrpc: '2.0', id: 1, error: { code: -32603 } });
        await turn();
        passed = reset.lastChecked === 0 && reset.status !== 'optimal' && (await state()).status === current.status && await page.evaluate(() => window.__healthCalls[0].aborted && window.__healthCalls[1].url === 'https://health-b.invalid');
      } else if (name === 'overlap') {
        await page.clock.runFor(3000);
        const pendingCount = await calls();
        await reply(0);
        await turn();
        await page.clock.runFor(1000);
        passed = pendingCount === 1 && await calls() === 2;
      }
      results.push({ name, passed, initialCalls: count });
    } catch (error) {
      results.push({ name, passed: false, fixtureError: String(error) });
    } finally {
      await page.goto('about:blank');
    }
  }
  return { passed: results.every(row => row.passed), total: results.length, failed: results.filter(row => !row.passed).map(row => row.name), results, fixtureOnly: true };
}

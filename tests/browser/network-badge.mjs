// Badge原版对照保留修复后的Hook，单独定位展示错误；只有localhost流量，RPC由fetch替身响应。
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:5198';
  await page.context().route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.clock.install({ time: new Date('2026-12-05T00:00:00Z') });
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.__badgeCalls = [];
    window.fetch = (url, options) => {
      if (!/^https:\/\/health-[ab]\.invalid$/.test(String(url))) return originalFetch(url, options);
      const call = { url: String(url), aborted: false };
      window.__badgeCalls.push(call);
      return new Promise((resolve, reject) => {
        call.reply = (body = { jsonrpc: '2.0', id: 1, result: '0x10' }) => resolve(new Response(JSON.stringify(body)));
        options.signal.addEventListener('abort', () => { call.aborted = true; reject(new DOMException('Fixture aborted', 'AbortError')); }, { once: true });
      });
    };
  });
  const results = [];
  const read = async () => ({ text: await page.locator('#badge-host').textContent(), indicator: await page.locator('#badge-host > div > span').first().getAttribute('class') });
  const render = props => page.evaluate(props => window.__renderBadge(props), props);
  const load = async (live = false) => {
    await page.goto(origin + '/tests/browser/network-badge-fixture.html?mode=' + (live ? 'live' : 'props'));
    await page.waitForFunction(() => window.__badgeReady);
  };
  const observed = async body => {
    await page.evaluate(body => window.__badgeCalls[0].reply(body), body);
    await page.waitForFunction(() => window.__badgeHealth?.lastChecked > 0);
  };
  const unobserved = value => value.text.includes('Not checked') && !value.text.includes('120ms') && !value.indicator.includes('emerald');
  const names = ['badge-default', 'badge-legacy-latency', 'badge-invalid-latency', 'badge-initial-health', 'badge-observed-offline', 'badge-observed-optimal', 'badge-observed-degraded', 'badge-invalid-health', 'probe-pending', 'probe-healthy', 'probe-degraded', 'probe-offline', 'probe-timeout', 'probe-endpoint-reset', 'badge-only-no-probe'];
  for (const name of names) {
    try {
      await load(name.startsWith('probe-'));
      let passed = false;
      if (name === 'badge-default' || name === 'probe-pending') passed = unobserved(await read());
      else if (name === 'badge-legacy-latency') {
        await render({ latencyMs: 42 });
        const value = await read();
        passed = value.text.includes('42ms') && value.indicator.includes('emerald');
      } else if (name === 'badge-invalid-latency') {
        passed = true;
        for (const latencyMs of [NaN, Infinity, -1]) {
          await render({ latencyMs });
          passed = unobserved(await read()) && passed;
        }
      } else if (name === 'badge-initial-health') {
        await render({ health: { status: 'offline', latencyMs: 0, lastChecked: 0 }, latencyMs: 42 });
        passed = unobserved(await read());
      } else if (name === 'badge-observed-offline') {
        await render({ health: { status: 'offline', latencyMs: 0, lastChecked: 1000 }, latencyMs: 42 });
        const value = await read();
        passed = value.text.includes('Offline') && !value.text.includes('0ms') && value.indicator.includes('red');
      } else if (name === 'badge-observed-optimal' || name === 'badge-observed-degraded') {
        const optimal = name === 'badge-observed-optimal';
        await render({ health: { status: optimal ? 'optimal' : 'degraded', latencyMs: optimal ? 320 : 400, lastChecked: 1000 }, latencyMs: 42 });
        const value = await read();
        passed = value.text.includes(optimal ? '320ms' : '400ms') && value.indicator.includes(optimal ? 'emerald' : 'amber');
      } else if (name === 'badge-invalid-health') {
        passed = true;
        for (const health of [null, {}, { status: 'unexpected', latencyMs: 42, lastChecked: 1000 }, { status: 'optimal', latencyMs: NaN, lastChecked: 1000 }, { status: 'optimal', latencyMs: -1, lastChecked: 1000 }, { status: 'optimal', latencyMs: 42, lastChecked: NaN }]) {
          await render({ health, latencyMs: 42 });
          passed = unobserved(await read()) && passed;
        }
      } else if (name === 'probe-healthy' || name === 'probe-degraded') {
        if (name === 'probe-degraded') await page.clock.runFor(400);
        await observed();
        const health = await page.evaluate(() => window.__badgeHealth);
        const value = await read();
        passed = value.text.includes(`• ${health.latencyMs}ms`) && value.indicator.includes(name === 'probe-healthy' ? 'emerald' : 'amber');
      } else if (name === 'probe-offline' || name === 'probe-timeout') {
        if (name === 'probe-offline') await observed({ jsonrpc: '2.0', id: 1, error: { code: -32603 } });
        else {
          await page.clock.runFor(8001);
          await page.waitForFunction(() => window.__badgeHealth?.lastChecked > 0);
        }
        const value = await read();
        passed = value.text.includes('Offline') && value.indicator.includes('red') && !value.text.includes('0ms');
      } else if (name === 'probe-endpoint-reset') {
        await observed();
        await page.evaluate(() => window.__renderBadgeProbe('https://health-b.invalid'));
        await page.waitForFunction(() => window.__badgeCalls.length === 2 && window.__badgeHealth.lastChecked === 0);
        passed = unobserved(await read());
      } else if (name === 'badge-only-no-probe') {
        await page.clock.runFor(16000);
        passed = await page.evaluate(() => window.__badgeCalls.length === 0);
      }
      results.push({ name, passed, ...await read() });
    } catch (error) { results.push({ name, passed: false, fixtureError: String(error) }); }
    finally { await page.goto('about:blank'); }
  }
  return { passed: results.every(row => row.passed), total: results.length, passedCount: results.filter(row => row.passed).length, failed: results.filter(row => !row.passed).map(row => row.name), results, fixtureOnly: true, originalBadgeUsesFixedHook: true, network: 'localhost only; no wallet/RPC' };
}

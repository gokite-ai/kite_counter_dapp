// 只允许本地fixture网络；浏览器API拒绝访问作为被测输入，不能误算为夹具失败。
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:5196';
  await page.context().route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const address = '0x' + '12'.repeat(20);
  const valid = { address, connectedAt: 1700000000000 };
  const results = [];
  const load = async (mode = 'normal', cached = null) => {
    const params = new URLSearchParams({ mode });
    if (cached !== null) params.set('cached', cached);
    await page.goto(origin + '/tests/browser/wallet-cache-fixture.html?' + params);
    await page.waitForFunction(() => window.__cacheReady === true);
    return page.evaluate(() => ({ session: window.__cacheCurrent?.session, error: window.__cacheError, cached: window.__readNativeCache() }));
  };
  const act = (action, mode = 'normal') => page.evaluate(({ action, mode, address }) => {
    window.__setCacheMode(mode);
    return window.__actCache(action, address);
  }, { action, mode, address });
  const cases = ['storage-getter-denied', 'read-and-cleanup-denied', 'malformed-cleanup-denied', 'invalid-cache-shapes', 'invalid-cache-cleanup-denied', 'save-quota', 'save-getter-denied', 'clear-denied', 'clear-getter-denied', 'valid-restore', 'valid-save', 'valid-clear', 'empty-cache', 'malformed-cleanup'];
  for (const name of cases) {
    try {
      let passed = false;
      if (name === 'storage-getter-denied' || name === 'read-and-cleanup-denied') {
        const value = await load(name === 'storage-getter-denied' ? 'blocked-getter' : 'read-and-remove-denied');
        passed = !value.error && value.session === null;
      } else if (name === 'malformed-cleanup-denied' || name === 'malformed-cleanup') {
        const value = await load(name === 'malformed-cleanup-denied' ? 'remove-denied' : 'normal', '{broken');
        passed = !value.error && value.session === null && (name !== 'malformed-cleanup' || value.cached === null);
      } else if (name === 'invalid-cache-shapes') {
        passed = true;
        for (const cached of [[], 'not a record', null, {}, { address: 7, connectedAt: 1 }, { address, connectedAt: '1' }, { address, connectedAt: -1 }, { address, connectedAt: 1.5 }]) {
          const value = await load('normal', JSON.stringify(cached));
          passed = passed && !value.error && value.session === null && value.cached === null;
        }
      } else if (name === 'invalid-cache-cleanup-denied') {
        const value = await load('remove-denied', '[]');
        passed = !value.error && value.session === null;
      } else if (name.startsWith('save-')) {
        await load();
        const value = await act('save', name === 'save-quota' ? 'quota' : 'blocked-getter');
        passed = !value.error && !value.boundary && value.session?.address === address && Number.isSafeInteger(value.session.connectedAt) && value.cached === null;
      } else if (name.startsWith('clear-')) {
        await load('normal', JSON.stringify(valid));
        const value = await act('clear', name === 'clear-denied' ? 'remove-denied' : 'blocked-getter');
        passed = !value.error && !value.boundary && value.session === null;
      } else if (name === 'valid-restore') {
        const value = await load('normal', JSON.stringify(valid));
        passed = !value.error && JSON.stringify(value.session) === JSON.stringify(valid);
      } else if (name === 'valid-save') {
        await load();
        const value = await act('save');
        passed = !value.error && value.session?.address === address && JSON.stringify(value.session) === value.cached;
      } else if (name === 'valid-clear') {
        await load('normal', JSON.stringify(valid));
        const value = await act('clear');
        passed = !value.error && value.session === null && value.cached === null;
      } else if (name === 'empty-cache') {
        const value = await load();
        passed = !value.error && value.session === null && value.cached === null;
      }
      results.push({ name, passed });
    } catch (error) { results.push({ name, passed: false, fixtureError: String(error) }); }
    finally { await page.goto('about:blank'); }
  }
  return { passed: results.every(row => row.passed), total: results.length, passedCount: results.filter(row => row.passed).length, failed: results.filter(row => !row.passed).map(row => row.name), results, fixtureOnly: true, network: 'localhost only; no wallet/RPC' };
}

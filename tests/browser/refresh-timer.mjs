// Playwright CLI callback. Real component and StrictMode; fake time, no wallet/RPC.
async (page) => {
  page.setDefaultTimeout(5000);
  await page.context().route('**/*', route => {
    return new URL(route.request().url()).origin === 'http://127.0.0.1:5194' ? route.continue() : route.abort();
  });
  await page.clock.install({ time: new Date('2026-12-05T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-05T00:00:01Z'));
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const calls = () => page.evaluate(() => window.__timerCalls);
  const flush = () => page.evaluate(() => window.__flushTimer());
  const runFor = async milliseconds => { await page.clock.runFor(milliseconds); await flush(); };
  const settle = async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await page.evaluate(() => window.__timerReady)) return;
      await page.waitForTimeout(10);
    }
    throw new Error('Timer fixture did not mount');
  };
  const results = [];
  for (const name of ['before-deadline', 'exact-deadline', 'strict-once', 'normal-once', 'callback-change', 'interval-change', 'late-callback', 'default-interval', 'cleanup', 'wall-clock', 'invalid-interval']) {
    const errorStart = errors.length;
    try {
      const strict = ['normal-once', 'wall-clock'].includes(name) ? '0' : '1';
      const query = name === 'default-interval' ? '?strict=' + strict : '?interval=1000&strict=' + strict;
      await page.goto('http://127.0.0.1:5194/tests/browser/refresh-timer-fixture.html' + query);
      await settle();
      let passed = false;
      if (name === 'before-deadline') {
        await runFor(999);
        passed = (await calls()).length === 0;
      } else if (name === 'exact-deadline') {
        await runFor(1000);
        passed = (await calls()).length === 1;
      } else if (['strict-once', 'normal-once'].includes(name)) {
        await runFor(1200);
        passed = (await calls()).length === 1;
      } else if (name === 'callback-change') {
        await runFor(500);
        await page.evaluate(() => window.__renderTimer({ label: 'latest' }));
        await runFor(500);
        const history = await calls();
        passed = history.length === 1 && history[0].label === 'latest';
      } else if (name === 'interval-change') {
        await runFor(500);
        await page.evaluate(() => window.__renderTimer({ intervalMs: 2000 }));
        await runFor(1900);
        const early = (await calls()).length;
        await runFor(100);
        passed = early === 0 && (await calls()).length === 1;
      } else if (name === 'late-callback') {
        await page.clock.fastForward(10000);
        await flush();
        const resumed = (await calls()).length;
        await runFor(200);
        passed = resumed === 1 && (await calls()).length === 1;
      } else if (name === 'default-interval') {
        await runFor(10000);
        passed = (await calls()).length === 1;
      } else if (name === 'cleanup') {
        await runFor(500);
        await page.evaluate(() => window.__unmountTimer());
        await runFor(5000);
        passed = (await calls()).length === 0;
      } else if (name === 'wall-clock') {
        await runFor(500);
        await page.clock.setSystemTime(new Date('2020-01-01T00:00:00Z'));
        await runFor(700);
        passed = (await calls()).length === 1;
      } else if (name === 'invalid-interval') {
        await page.evaluate(() => window.__renderTimer({ intervalMs: 0 }));
        const error = await page.locator('#timer-error').count() ? await page.locator('#timer-error').textContent() : '';
        passed = error.includes('Refresh interval must be finite and positive') && (await calls()).length === 0;
      }
      const unexpected = errors.slice(errorStart).filter(message => !(name === 'invalid-interval' && message.includes('Refresh interval must be finite and positive')));
      if (unexpected.length) throw new Error('Unexpected page errors: ' + unexpected.join('; '));
      results.push({ name, passed, calls: await calls() });
    } catch (error) {
      results.push({ name, passed: false, fixtureError: String(error) });
    } finally {
      await page.goto('about:blank');
    }
  }
  return { passed: results.every(row => row.passed), total: results.length, failed: results.filter(row => !row.passed).map(row => row.name), results, fixtureOnly: true };
}

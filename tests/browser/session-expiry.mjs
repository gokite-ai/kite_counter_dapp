// 实际React18+受控浏览器时间；所有外部网络请求都禁止。
async (page) => {
  page.setDefaultTimeout(5000);
  await page.context().route('**/*', route => new URL(route.request().url()).origin === 'http://127.0.0.1:5195' ? route.continue() : route.abort());
  await page.clock.install({ time: new Date('2026-12-05T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-05T00:00:01Z'));
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const calls = kind => page.evaluate(kind => window.__expiryCalls.filter(call => call.kind === kind), kind);
  const flush = () => page.evaluate(() => window.__flushExpiry());
  const runFor = async ms => { await page.clock.runFor(ms); await flush(); };
  const load = async (duration = 2, strict = true, callbacks = true) => {
    await page.goto(`http://127.0.0.1:5195/tests/browser/session-expiry-fixture.html?duration=${duration}&strict=${strict ? 1 : 0}&callbacks=${callbacks ? 1 : 0}`);
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await page.evaluate(() => window.__expiryReady)) { ready = true; break; }
      await page.waitForTimeout(10);
    }
    if (!ready) throw new Error('Session expiry fixture did not mount');
    await runFor(0);
  };
  const display = () => page.locator('#expiry-host .font-mono').textContent();
  const results = [];
  for (const name of ['strict-expire-once', 'strict-warn-once', 'duration-reset', 'callback-deadline', 'delayed-expiry', 'warning-threshold-crossing', 'zero-duration', 'invalid-duration', 'before-deadline', 'cleanup', 'optional-callbacks', 'wall-clock', 'expired-rerender', 'normal-expire-once']) {
    const errorStart = errors.length;
    try {
      let passed = false;
      if (['strict-expire-once', 'normal-expire-once'].includes(name)) {
        const duration = name === 'strict-expire-once' ? 2 : 1;
        await load(duration, name === 'strict-expire-once');
        // 连续经过两个计时事件再提交React更新，覆盖批处理下的updater重放。
        await runFor(duration * 1000);
        passed = (await calls('expire')).length === 1 && await display() === '00:00';
      } else if (name === 'strict-warn-once') {
        await load(62);
        await runFor(2000);
        const warned = await calls('warn');
        passed = warned.length === 1 && warned[0].remaining === 60;
      } else if (name === 'duration-reset') {
        await load(5);
        await runFor(2000);
        await page.evaluate(() => window.__renderExpiry({ durationSeconds: 2 }));
        const reset = await display();
        await runFor(1999);
        const early = (await calls('expire')).length;
        await runFor(1);
        passed = reset === '00:02' && early === 0 && (await calls('expire')).length === 1;
      } else if (name === 'callback-deadline') {
        await load();
        await runFor(1500);
        await page.evaluate(() => window.__renderExpiry({ label: 'latest' }));
        await runFor(500);
        const expired = await calls('expire');
        passed = expired.length === 1 && expired[0].label === 'latest';
      } else if (name === 'delayed-expiry') {
        await load();
        await page.clock.fastForward(5000);
        await flush();
        passed = (await calls('expire')).length === 1 && await display() === '00:00';
      } else if (name === 'warning-threshold-crossing') {
        await load(70);
        await page.clock.fastForward(15000);
        await flush();
        const warned = await calls('warn');
        passed = warned.length === 1 && warned[0].remaining === 55 && await display() === '00:55';
      } else if (name === 'zero-duration') {
        await load(0);
        passed = (await calls('expire')).length === 1 && (await calls('warn')).length === 0;
      } else if (name === 'invalid-duration') {
        passed = true;
        for (const durationSeconds of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER]) {
          await load(5);
          const before = (await calls('expire')).length + (await calls('warn')).length;
          await page.evaluate(durationSeconds => window.__renderExpiry({ durationSeconds }), durationSeconds);
          const error = await page.locator('#expiry-error').count() ? await page.locator('#expiry-error').textContent() : '';
          passed = passed && error.includes('Session duration must be a non-negative safe integer') && (await calls('expire')).length + (await calls('warn')).length === before;
        }
      } else if (name === 'before-deadline') {
        await load();
        await runFor(1999);
        passed = (await calls('expire')).length === 0;
      } else if (name === 'cleanup') {
        await load(70);
        await page.evaluate(() => window.__unmountExpiry());
        await runFor(100000);
        passed = (await calls('expire')).length === 0 && (await calls('warn')).length === 0;
      } else if (name === 'optional-callbacks') {
        await load(2, true, false);
        await runFor(2000);
        passed = await display() === '00:00' && (await calls('expire')).length === 0 && (await calls('warn')).length === 0;
      } else if (name === 'wall-clock') {
        await load(2, false);
        await runFor(500);
        await page.clock.setSystemTime(new Date('2020-01-01T00:00:00Z'));
        await runFor(1500);
        passed = (await calls('expire')).length === 1;
      } else if (name === 'expired-rerender') {
        await load(1, false);
        await runFor(1000);
        await page.evaluate(() => window.__renderExpiry({ label: 'latest' }));
        await runFor(3000);
        passed = (await calls('expire')).length === 1;
      }
      const unexpected = errors.slice(errorStart).filter(message => !(name === 'invalid-duration' && message.includes('Session duration must be a non-negative safe integer')));
      if (unexpected.length) throw new Error('Unexpected page errors: ' + unexpected.join('; '));
      results.push({ name, passed, calls: await page.evaluate(() => window.__expiryCalls) });
    } catch (error) {
      results.push({ name, passed: false, fixtureError: String(error) });
    } finally {
      await page.goto('about:blank');
    }
  }
  return { passed: results.every(row => row.passed), total: results.length, failed: results.filter(row => !row.passed).map(row => row.name), results, fixtureOnly: true };
}

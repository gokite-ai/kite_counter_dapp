// 浏览器只访问本地fixture；断言直接检查number，不让JSON的NaN->null转换掩盖错误。
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:5197';
  await page.context().route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const load = async initial => {
    await page.goto(origin + '/tests/browser/batch-numbers-fixture.html');
    await page.waitForFunction(() => window.__batchReady);
    await page.evaluate(value => window.__renderBatch(value), initial);
  };
  const act = actions => page.evaluate(actions => window.__actBatch(actions), actions);
  const inspect = () => page.evaluate(() => {
    const { simulation, steps } = window.__batchCurrent;
    return { valid: simulation.isValid, count: simulation.projectedCount,
      finite: Number.isFinite(simulation.projectedCount), safe: Number.isSafeInteger(simulation.projectedCount),
      warnings: simulation.warnings.length, gas: simulation.estimatedGasUnits, steps: steps.length };
  });
  const invalid = value => value.valid === false && value.safe && value.count >= 0 && value.warnings > 0;
  const names = ['invalid-initial-values', 'invalid-increment-deltas', 'invalid-decrement-deltas', 'overflow-single-increment', 'overflow-accumulated', 'invalid-step-followed-by-reset', 'prop-change-to-invalid', 'clear-invalid-step', 'normal-sequence', 'underflow-control', 'largest-exact-integer', 'finite-normalization', 'reset-unused-delta', 'initial-reactivity'];
  const results = [];
  for (const name of names) {
    const start = errors.length;
    try {
      let passed = false;
      if (name === 'invalid-initial-values') {
        passed = true;
        for (const value of [NaN, Infinity, -Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
          await load(value);
          passed = invalid(await inspect()) && passed;
        }
      } else if (name === 'invalid-increment-deltas' || name === 'invalid-decrement-deltas') {
        passed = true;
        for (const delta of [NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
          await load(5);
          await act([[name === 'invalid-increment-deltas' ? 'increment' : 'decrement', delta]]);
          passed = invalid(await inspect()) && passed;
        }
      } else if (name === 'overflow-single-increment' || name === 'overflow-accumulated') {
        await load(name === 'overflow-single-increment' ? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER - 1);
        await act(name === 'overflow-single-increment' ? [['increment', 1]] : [['increment', 1], ['increment', 1]]);
        passed = invalid(await inspect());
      } else if (name === 'invalid-step-followed-by-reset') {
        await load(5);
        await act([['increment', NaN], ['reset', 1]]);
        const value = await inspect();
        passed = invalid(value) && value.count === 0;
      } else if (name === 'prop-change-to-invalid') {
        await load(5);
        await act([['increment', 2]]);
        await page.evaluate(() => window.__renderBatch(NaN));
        passed = invalid(await inspect());
      } else if (name === 'clear-invalid-step') {
        await load(5);
        await act([['increment', NaN]]);
        const before = await inspect();
        await act([['clear']]);
        const after = await inspect();
        passed = invalid(before) && after.valid && after.count === 5 && after.steps === 0 && after.gas === 21000;
      } else if (name === 'normal-sequence') {
        await load(5);
        await act([['increment', 2], ['decrement', 1], ['reset', 1], ['increment', 3]]);
        const value = await inspect();
        passed = value.valid && value.count === 3 && value.gas === 86000 && value.warnings === 0;
      } else if (name === 'underflow-control') {
        await load(2);
        await act([['decrement', 3]]);
        const value = await inspect();
        passed = invalid(value) && value.count === 0 && value.gas === 36000;
      } else if (name === 'largest-exact-integer') {
        await load(Number.MAX_SAFE_INTEGER - 1);
        await act([['increment', 1]]);
        const value = await inspect();
        passed = value.valid && value.safe && value.count === Number.MAX_SAFE_INTEGER;
      } else if (name === 'finite-normalization') {
        await load(0);
        await act([['increment', 2.9], ['increment', -7], ['increment', 0]]);
        const value = await inspect();
        passed = value.valid && value.count === 4 && value.gas === 66000;
      } else if (name === 'reset-unused-delta') {
        await load(5);
        await act([['reset', NaN]]);
        const value = await inspect();
        passed = value.valid && value.count === 0 && value.gas === 41000;
      } else if (name === 'initial-reactivity') {
        await load(2);
        await act([['increment', 3]]);
        await page.evaluate(() => window.__renderBatch(7));
        const value = await inspect();
        passed = value.valid && value.count === 10;
      }
      if (errors.length !== start) throw new Error('Unexpected browser error: ' + errors.slice(start).join('; '));
      results.push({ name, passed, observed: await inspect() });
    } catch (error) { results.push({ name, passed: false, fixtureError: String(error) }); }
    finally { await page.goto('about:blank'); }
  }
  return { passed: results.every(row => row.passed), total: results.length, passedCount: results.filter(row => row.passed).length, failed: results.filter(row => !row.passed).map(row => row.name), results, fixtureOnly: true, network: 'localhost only; no wallet/RPC' };
}

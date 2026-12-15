// 使用真实React组件检查异步边界；page来自Playwright CLI，不创建链上操作。
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:5197';
  await page.context().route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  const pause = () => page.waitForTimeout(30);
  const state = () => page.evaluate(() => ({
    events: window.__modalEvents, unhandled: window.__modalUnhandled,
    visible: Boolean(document.querySelector('#modal-host h3')),
    alert: document.querySelector('[role=alert]')?.textContent || '',
    slider: document.querySelector('input[type=range]')?.value ?? null,
  }));
  const load = async kind => {
    await page.goto(`${origin}/tests/browser/modal-submissions-fixture.html?kind=${kind}`);
    await page.waitForFunction(() => window.__modalReady);
  };
  const trigger = async kind => {
    if (kind === 'batch') await page.getByRole('button', { name: /Execute/ }).click();
    else await page.locator('input[type=range]').press('End');
    await pause();
  };
  const settle = async (index = 0, reject = false) => {
    await page.evaluate(({ index, reject }) => window.__settleModal(index, reject), { index, reject });
    await pause();
  };
  const render = changes => page.evaluate(changes => window.__renderModal(changes), changes);
  const actions = s => s.events.filter(e => e.type === 'action');
  const closes = s => s.events.filter(e => e.type === 'close');
  const results = [];
  for (const kind of ['batch', 'reset']) {
    for (const name of ['success', 'async-rejection', 'sync-throw', 'pending-lock', 'hidden-success',
      'reopened-success', 'reopened-rejection', 'unmounted-success', 'retry-after-rejection', 'close-clears-failure', 'input-control']) {
      const firstError = pageErrors.length;
      try {
        await load(kind);
        let passed;
        if (name === 'input-control') {
          if (kind === 'batch') {
            await page.getByRole('button', { name: '+10', exact: true }).click();
            await trigger(kind);
            const s = await state();
            passed = actions(s).length === 1 && actions(s)[0].count === 10;
            await settle();
          } else {
            await page.locator('input[type=range]').press('ArrowRight');
            const s = await state();
            passed = Number(s.slider) > 0 && Number(s.slider) < 100 && actions(s).length === 0;
          }
        } else {
          if (name === 'sync-throw') await render({ mode: 'throw' });
          await trigger(kind);
          if (name === 'success') {
            await settle();
            const s = await state();
            passed = actions(s).length === 1 && closes(s).length === 1 && !s.visible && !s.unhandled.length;
          } else if (name === 'async-rejection' || name === 'sync-throw') {
            if (name === 'async-rejection') await settle(0, true);
            const s = await state();
            passed = s.visible && Boolean(s.alert) && !s.alert.includes('fixture-only') && !closes(s).length && !s.unhandled.length
              && (kind !== 'reset' || s.slider === '0');
          } else if (name === 'pending-lock') {
            const cancelDisabled = await page.getByRole('button', { name: 'Cancel', exact: true }).isDisabled();
            const controlsDisabled = kind === 'batch'
              ? (await Promise.all(['+3', '+5', '+10', '+20'].map(label => page.getByRole('button', { name: label, exact: true }).isDisabled()))).every(Boolean)
              : await page.locator('input[type=range]').isDisabled();
            passed = cancelDisabled && controlsDisabled && actions(await state()).length === 1;
            await settle();
          } else if (['hidden-success', 'reopened-success', 'reopened-rejection'].includes(name)) {
            await render({ isOpen: false });
            if (name !== 'hidden-success') await render({ isOpen: true });
            await settle(0, name === 'reopened-rejection');
            const s = await state();
            passed = !closes(s).length && s.visible === (name !== 'hidden-success') && !s.alert && !s.unhandled.length;
            if (name !== 'hidden-success' && passed) {
              await trigger(kind);
              passed = actions(await state()).length === 2;
              await settle(1);
            }
          } else if (name === 'unmounted-success') {
            await page.evaluate(() => window.__unmountModal());
            await settle();
            const s = await state();
            passed = !closes(s).length && !s.unhandled.length;
          } else if (name === 'retry-after-rejection') {
            await settle(0, true);
            const failed = await state();
            await trigger(kind);
            const retry = await state();
            await settle(1);
            const done = await state();
            passed = Boolean(failed.alert) && !failed.unhandled.length && !retry.alert && actions(retry).length === 2
              && closes(done).length === 1 && !done.unhandled.length;
          } else {
            await settle(0, true);
            const failed = await state();
            await render({ isOpen: false });
            await render({ isOpen: true });
            const s = await state();
            passed = Boolean(failed.alert) && s.visible && !s.alert && !s.unhandled.length;
          }
        }
        if (pageErrors.length !== firstError) throw new Error(pageErrors.slice(firstError).join('; '));
        results.push({ name: `${kind}-${name}`, passed, observed: await state() });
      } catch (error) {
        results.push({ name: `${kind}-${name}`, passed: false, fixtureError: String(error) });
      } finally {
        await page.goto('about:blank');
      }
    }
  }
  return { total: results.length, passed: results.filter(x => x.passed).length,
    failed: results.filter(x => !x.passed).map(x => x.name), fixtureErrors: results.filter(x => x.fixtureError).length,
    results, fixtureOnly: true, componentsMountedByApp: false, realPaymentOrRPCClaimed: false };
}

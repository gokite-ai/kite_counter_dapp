// Playwright CLI传入真实page；每个用例均加载真实导出组件，不复制组件实现。
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:5198';
  await page.context().route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const pause = () => page.waitForTimeout(30);
  const button = () => page.locator('#copy-host button');
  const state = () => page.evaluate(() => ({
    label: document.querySelector('#copy-host button')?.textContent || '',
    disabled: document.querySelector('#copy-host button')?.disabled ?? null,
    alert: document.querySelector('[role=alert]')?.textContent || '',
    timers: window.__copyActiveTimers(), writes: window.__copyWrites,
    errors: window.__copyErrors, submits: window.__copySubmits,
  }));
  const settle = async (index = 0, reject = false) => {
    await page.evaluate(({index,reject}) => window.__settleCopy(index,reject), {index,reject});
    await pause();
  };
  const render = async options => { await page.evaluate(options => window.__renderCopy(options),options); await pause(); };
  const copied = s => s.label.includes('Copied');
  const clean = s => !s.errors.length;
  const results = [];
  for (const name of ['pending-result','success-timer','async-rejection','sync-throw','unavailable-api','retry',
    'changed-after-success','changed-pending-success','changed-pending-rejection','unmounted-success',
    'unmounted-rejection','form-control','exact-text-control']) {
    try {
      await page.goto(origin + '/tests/browser/clipboard-result-fixture.html');
      await page.waitForFunction(() => window.__copyReady);
      if (name === 'sync-throw') await render({mode:'throw'});
      if (name === 'unavailable-api') await render({mode:'missing'});
      await button().click();
      await pause();
      let passed;
      if (name === 'pending-result') {
        const s = await state();
        passed = !copied(s) && s.disabled && s.timers === 0 && s.writes.length === 1 && clean(s);
        await settle();
      } else if (name === 'success-timer') {
        const before = await state();
        await settle();
        const after = await state();
        await page.evaluate(() => window.__fireCopyTimer());
        await pause();
        const done = await state();
        passed = !copied(before) && before.timers === 0 && copied(after) && !after.disabled && after.timers === 1
          && !copied(done) && !done.timers && clean(done);
      } else if (['async-rejection','sync-throw','unavailable-api'].includes(name)) {
        if (name === 'async-rejection') await settle(0,true);
        const s = await state();
        passed = Boolean(s.alert) && !s.alert.includes('fixture-only') && !s.disabled && !copied(s) && !s.timers && clean(s);
      } else if (name === 'retry') {
        await settle(0,true);
        const failed = await state();
        await button().click();
        const retry = await state();
        await settle(1);
        const done = await state();
        passed = Boolean(failed.alert) && clean(failed) && !retry.alert && copied(done) && done.writes.length === 2 && clean(done);
      } else if (name === 'changed-after-success') {
        await settle();
        await render({text:'0x'+'b'.repeat(40)});
        const changed = await state();
        await button().click();
        await settle(1);
        // 已清理的旧计时器即使恰好已排入队列，也不能清除新地址的成功提示。
        await page.evaluate(() => window.__fireCopyTimer(0,true));
        await pause();
        const s = await state();
        passed = !copied(changed) && !changed.timers && copied(s) && s.timers === 1 && clean(s);
      } else if (name.startsWith('changed-pending')) {
        await render({text:'0x'+'b'.repeat(40)});
        const before = await state();
        await settle(0,name.endsWith('rejection'));
        const changed = await state();
        await button().click();
        await settle(1);
        const done = await state();
        passed = !copied(before) && before.disabled && !copied(changed) && !changed.disabled && !changed.alert
          && !changed.timers && clean(changed) && copied(done) && done.writes[1] === '0x'+'b'.repeat(40) && clean(done);
      } else if (name.startsWith('unmounted')) {
        await page.evaluate(() => window.__unmountCopy());
        await settle(0,name.endsWith('rejection'));
        const s = await state();
        passed = !s.label && !s.timers && clean(s);
      } else if (name === 'form-control') {
        passed = (await state()).submits === 0;
        await settle();
      } else {
        await settle();
        const s = await state();
        passed = s.writes.length === 1 && s.writes[0] === '0x'+'a'.repeat(40) && clean(s);
      }
      results.push({name,passed,observed:await state()});
    } catch (error) {
      results.push({name,passed:false,fixtureError:String(error)});
    } finally {
      await page.goto('about:blank');
    }
  }
  return {total:results.length,passed:results.filter(x=>x.passed).length,
    failed:results.filter(x=>!x.passed).map(x=>x.name),fixtureErrors:results.filter(x=>x.fixtureError).length,
    results,fixtureOnly:true,componentMountedByApp:false,systemClipboardAccessed:false,realPaymentOrRPCClaimed:false};
}

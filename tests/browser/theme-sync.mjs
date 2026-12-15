// Playwright CLI page：只验证实际组件对html.dark、选择状态和订阅的同步。
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:5199';
  await page.context().route('**/*',route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const pause = () => page.waitForTimeout(30);
  const state = () => page.evaluate(() => ({
    dark:document.documentElement.classList.contains('dark'),
    selected:[...document.querySelectorAll('#theme-host button')].find(button => button.classList.contains('font-bold'))?.textContent.trim() || '',
    saved:window.__themeSaved(),writes:window.__themeWrites,listeners:window.__themeListeners(),
    errors:window.__themeErrors,failed:Boolean(document.querySelector('#theme-failed')),
  }));
  const click = async label => { await page.getByRole('button',{name:label,exact:true}).click(); await pause(); };
  const change = async dark => { await page.evaluate(dark=>window.__changeThemeMedia(dark),dark); await pause(); };
  const results = [];
  const configs = {
    'default-dark':'',
    'restored-dark':'saved=dark',
    'restored-light':'saved=light&initial=dark',
    'restored-auto-dark':'saved=system&media=dark',
    'restored-auto-light':'saved=system&media=light&initial=dark',
    'auto-media-change':'saved=system&media=light',
    'explicit-dark-control':'media=light',
    'explicit-light-control':'media=dark&initial=dark',
    'leave-auto':'saved=system&media=light',
    'unmount-auto-control':'media=dark',
    'invalid-stored':'saved=unknown-mode',
    'storage-get-denied':'getDenied=1',
    'storage-set-denied':'setDenied=1&initial=dark',
    'no-media-api':'noMedia=1',
    'selection-persistence-control':'media=dark',
  };
  for (const [name,query] of Object.entries(configs)) {
    try {
      await page.goto(origin+'/tests/browser/theme-sync-fixture.html?'+query);
      await page.waitForFunction(()=>window.__themeReady);
      await pause();
      let passed;
      if (name === 'auto-media-change') {
        await change(true);
        const dark = await state();
        await change(false);
        const light = await state();
        passed = dark.dark && !light.dark && light.selected==='Auto' && light.listeners===1 && !light.writes.length;
      } else if (name.startsWith('explicit-')) {
        const dark = name==='explicit-dark-control';
        await click(dark?'Dark':'Light');
        await change(!dark);
        const s = await state();
        passed = s.dark===dark && s.selected===(dark?'Dark':'Light') && s.saved===(dark?'dark':'light') && !s.listeners;
      } else if (name==='leave-auto') {
        const before = await state();
        await click('Light');
        await change(true);
        const s = await state();
        passed = before.listeners===1 && !s.listeners && !s.dark && s.selected==='Light';
      } else if (name==='unmount-auto-control') {
        await click('Auto');
        await page.evaluate(()=>window.__unmountTheme());
        await change(false);
        const s = await state();
        passed = s.dark && !s.listeners && !s.selected;
      } else if (name==='storage-get-denied') {
        const before = await state();
        if (!before.failed) await click('Light');
        const s = await state();
        passed = before.dark && !s.dark && s.selected==='Light' && !s.failed;
      } else if (name==='storage-set-denied') {
        await click('Light');
        const s = await state();
        passed = !s.dark && s.selected==='Light' && !s.writes.length;
      } else if (name==='no-media-api') {
        await click('Auto');
        const s = await state();
        passed = s.dark && s.selected==='Auto' && !s.listeners;
      } else if (name==='selection-persistence-control') {
        await click('Light');
        await click('Auto');
        const s = await state();
        passed = s.dark && s.selected==='Auto' && s.saved==='system' && JSON.stringify(s.writes)===JSON.stringify(['light','system']);
      } else {
        const s = await state();
        const light = ['restored-light','restored-auto-light'].includes(name);
        const selected = name.includes('auto')?'Auto':light?'Light':'Dark';
        passed = s.dark===!light && s.selected===selected && !s.writes.length;
      }
      const observed = await state();
      passed = passed && !observed.errors.length && !observed.failed;
      results.push({name,passed,observed});
    } catch (error) {
      results.push({name,passed:false,fixtureError:String(error)});
    } finally { await page.goto('about:blank'); }
  }
  return {total:results.length,passed:results.filter(x=>x.passed).length,
    failed:results.filter(x=>!x.passed).map(x=>x.name),fixtureErrors:results.filter(x=>x.fixtureError).length,
    results,fixtureOnly:true,componentMountedByApp:false,personalSettingsAccessed:false,realPaymentOrRPCClaimed:false};
}

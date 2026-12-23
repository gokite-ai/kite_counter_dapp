// Playwright CLI callback. Run in a fresh session against Vite on port 5188.
async (page) => {
  const origin = 'http://127.0.0.1:5188';
  const hash = '0x' + 'ab'.repeat(32);
  const explorer = 'https://testnet.kitescan.ai/tx/' + hash;
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const button = name => page.getByRole('button', { name, exact: true });
  const counter = page.getByRole('region', { name: 'Counter' });
  const status = text => counter.getByRole('status').filter({ hasText: text }).waitFor();
  const writesLocked = async locked => {
    for (const name of ['+1', '−1']) {
      check(await button(name).isDisabled() === locked, 'Unexpected write lock on ' + name);
    }
  };
  const receipt = success => ({
    transactionHash: hash, transactionIndex: '0x0', blockNumber: '0x2',
    blockHash: '0x' + 'cd'.repeat(32), from: '0x' + '1'.repeat(40),
    to: '0x67924334CAC5f87ce009FF0568E01930a74A1aEA', contractAddress: null,
    gasUsed: '0x6500', cumulativeGasUsed: '0x6500', effectiveGasPrice: '0x1',
    logs: [], logsBloom: '0x' + '00'.repeat(256), status: success ? '0x1' : '0x0',
  });

  page.setDefaultTimeout(5000);
  await page.clock.install();
  await page.addInitScript(({ appOrigin, txHash }) => {
    if (location.origin !== appOrigin) return;
    localStorage.removeItem('kite-counter.wallet');
    window.sends = 0;
    Object.defineProperty(window, 'ethereum', { configurable: true, value: {
      on() {},
      removeListener() {},
      async request({ method }) {
        if (method === 'eth_chainId') return '0x940';
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return ['0x' + '1'.repeat(40)];
        if (method !== 'eth_sendTransaction') throw new Error('Unexpected wallet call: ' + method);
        window.sends++;
        return txHash;
      },
    } });
  }, { appOrigin: origin, txHash: hash });

  let count, lookups, responses;
  const answer = query => {
    const reply = { jsonrpc: '2.0', id: query.id };
    switch (query.method) {
      case 'eth_chainId': return { ...reply, result: '0x940' };
      case 'eth_blockNumber': return { ...reply, result: '0x2' };
      case 'eth_call': return { ...reply, result: '0x' + count.toString(16).padStart(64, '0') };
      case 'eth_getTransactionReceipt': {
        lookups.push(query.params[0]);
        const outcome = responses.shift();
        if (outcome === 'error') return { ...reply, error: { code: -32000, message: 'Temporary failure' } };
        if (outcome === 'pending' || !outcome) return { ...reply, result: null };
        if (outcome === 'confirmed') count++;
        return { ...reply, result: receipt(outcome === 'confirmed') };
      }
      default: throw new Error('Unexpected RPC: ' + query.method);
    }
  };
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.origin === 'https://fonts.googleapis.com') return route.fulfill({ contentType: 'text/css', body: '' });
    if (url.origin !== 'https://rpc-testnet.gokite.ai') return route.abort();
    const payload = request.postDataJSON();
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(answer) : answer(payload) });
  });

  const waitForLookup = () => page.waitForResponse(response =>
    response.url().startsWith('https://rpc-testnet.gokite.ai/') &&
    response.request().postData()?.includes('eth_getTransactionReceipt'));

  const results = [];
  for (const scenario of ['confirmed', 'reverted', 'recovery']) {
    count = 7;
    lookups = [];
    responses = scenario === 'recovery' ? ['pending', 'error', 'confirmed'] : [scenario];
    try {
      await page.goto(origin);
      await counter.getByText('7', { exact: true }).waitFor();
      // Allow silent wallet restoration to run and expire ethers' short read cache.
      await page.clock.fastForward(1000);
      await button('Connect wallet').click();
      await button('Browser wallet').click();
      await button('Done').click();
      await Promise.all([waitForLookup(), button('+1').click()]);

      if (scenario === 'recovery') {
        await status('Broadcast');
        await counter.locator('a[href="' + explorer + '"]').waitFor();
        await writesLocked(true);
        // Skip the 60-second polling window while the original hash is pending.
        await page.clock.fastForward(61000);
        for (const expected of [1, 2]) {
          await status('Confirmation unavailable');
          await writesLocked(true);
          check(lookups.length === expected, 'Unexpected lookup count before retry');
          check(await page.getByText('Recent Activity').count() === 0, 'Premature activity');
          await page.clock.fastForward(1000);
          // Two clicks in the same turn exercise the guard before React re-renders.
          await Promise.all([
            waitForLookup(),
            button('Check status').evaluate(el => { el.click(); el.click(); }),
          ]);
        }
      }

      const success = scenario !== 'reverted';
      await status(success ? 'Transaction confirmed' : 'Transaction reverted');
      await counter.getByText(success ? '8' : '7', { exact: true }).waitFor();
      await writesLocked(false);
      await page.getByText(success ? 'Confirmed' : 'Reverted', { exact: true }).waitFor();
      await counter.locator('a[href="' + explorer + '"]').waitFor();
      check(await page.getByTitle('View on KiteScan').count() === 1, 'Expected a single activity');
      check(await page.getByTitle('View on KiteScan').getAttribute('href') === explorer, 'Wrong activity hash');
      check(await button('Check status').count() === 0, 'Retry still available');
      check(await page.evaluate(() => window.sends) === 1, 'Unexpected wallet resubmission');
      check(!responses.length && lookups.every(value => value === hash), 'Wrong receipt sequence or hash');
      check(lookups.length === (scenario === 'recovery' ? 3 : 1), 'Duplicate receipt lookup');
      results.push({ scenario, passed: true });
    } catch (error) {
      results.push({ scenario, passed: false, error: String(error), lookups: lookups.length });
    } finally {
      await page.goto('about:blank');
    }
  }
  const failed = results.filter(row => !row.passed).map(row => row.scenario);
  return { passed: !failed.length, total: results.length, failed, results };
}

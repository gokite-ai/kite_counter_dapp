// Actual App, local RPC fixture only. No wallet interaction or transactions.
async (page) => {
  const origin = "http://127.0.0.1:5189";
  let count = 7;
  await page.context().route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== "https://rpc-testnet.gokite.ai") return route.abort();
    const answer = query => {
      const values = { eth_chainId: "0x940", eth_blockNumber: "0x1", eth_call: "0x" + count.toString(16).padStart(64, "0") };
      if (!Object.hasOwn(values, query.method)) throw new Error("Unexpected RPC: " + query.method);
      return { jsonrpc: "2.0", id: query.id, result: values[query.method] };
    };
    const payload = route.request().postDataJSON();
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(answer) : answer(payload) });
  });
  await page.goto(origin);
  const section = page.getByRole("region", { name: "Counter", exact: true });
  const heading = section.getByRole("heading", { name: "Counter", exact: true });
  const sync = section.getByRole("button", { name: "Sync", exact: true });
  await section.locator("p[aria-live]").filter({ hasText: /^7$/ }).waitFor();
  const results = [];
  for (const width of [320, 360, 480, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const percent of [100, 150, 200]) {
      await page.evaluate(p => { document.documentElement.style.fontSize = p + "%"; }, percent);
      const dimensions = await heading.evaluate(h => {
        const row = h.parentElement;
        const outer = row.getBoundingClientRect();
        const parts = [h, row.querySelector("button")].map(el => {
          const box = el.getBoundingClientRect();
          return { text: el.textContent, left: box.left, right: box.right, top: box.top,
            bottom: box.bottom, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
        });
        const [a, b] = parts;
        const contains = parts.every(p => p.left >= outer.left - 1 && p.right <= outer.right + 1 && p.scrollWidth <= p.clientWidth + 1);
        const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        return { parts, rowWidth: outer.width, rowScrollWidth: row.scrollWidth, contains, overlap };
      });
      results.push({ width, percent, ...dimensions, passed: dimensions.contains && !dimensions.overlap && dimensions.rowScrollWidth <= dimensions.rowWidth + 1 });
    }
  }
  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const failed = results.filter(r => !r.passed);
  // Only exercise the read-only sync after checking geometry.
  if (failed.length) throw new Error("Counter heading reflow failed: " + JSON.stringify(failed));
  count = 8;
  await sync.click();
  await section.locator("p[aria-live]").filter({ hasText: /^8$/ }).waitFor();
  return { passed: true, total: results.length, results, syncUpdated: true, fixtureOnly: true };
}

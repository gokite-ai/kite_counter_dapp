// Playwright CLI callback for the real App; start Vite at port 5188.
// RPC and provider are local fixtures. No transaction, signature or real wallet.
async (page) => {
  await page.context().route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:5188") return route.continue();
    if (url.origin !== "https://rpc-testnet.gokite.ai") return route.abort();
    const values = { eth_chainId: "0x940", eth_blockNumber: "0x1", eth_call: "0x" + "0".repeat(63) + "7" };
    const reply = (query) => {
      if (!(query.method in values)) throw new Error("Unexpected RPC method: " + query.method);
      return { jsonrpc: "2.0", id: query.id, result: values[query.method] };
    };
    const payload = route.request().postDataJSON();
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(reply) : reply(payload) });
  });
  await page.addInitScript(() => {
    localStorage.clear();
    Object.defineProperty(window, "ethereum", { configurable: true, value: {
      on() {},
      removeListener() {},
      async request({ method }) {
        if (method === "eth_accounts" || method === "eth_requestAccounts") return ["0x" + "1".repeat(40)];
        if (method === "eth_chainId") return "0x940";
        throw new Error("Unexpected wallet method: " + method);
      },
    } });
  });

  await page.goto("http://127.0.0.1:5188/");
  const results = [];
  for (const connected of [false, true]) {
    if (connected) {
      await page.setViewportSize({ width: 768, height: 800 });
      await page.evaluate(() => { document.documentElement.style.fontSize = "100%"; });
      await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
      await page.getByRole("button", { name: "Browser wallet", exact: true }).click();
      await page.getByRole("button", { name: "Done", exact: true }).click();
    }
    const name = connected ? "Connected wallet" : "Connect wallet";
    const trigger = page.getByRole("button", { name, exact: true });
    await trigger.waitFor();
    for (const width of [320, 360, 480, 768]) {
      await page.setViewportSize({ width, height: 800 });
      for (const percent of [100, 150, 200]) {
        // Model a larger browser default font size while retaining the viewport.
        await page.evaluate((n) => { document.documentElement.style.fontSize = n + "%"; }, percent);
        const dimensions = await page.locator("header").evaluate((header) => {
          const box = header.getBoundingClientRect();
          const parts = [...header.querySelectorAll("h1, a, .wallet-trigger")].filter((e) => e.getClientRects().length);
          const bounds = parts.map((el) => {
            const rect = el.getBoundingClientRect();
            return { name: el.textContent, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
          });
          return { width: box.width, scrollWidth: header.scrollWidth, bounds,
            contained: bounds.every((r) => r.left >= box.left - 1 && r.right <= box.right + 1),
            overlap: bounds.some((a, i) => bounds.slice(i + 1).some((b) =>
              a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)) };
        });
        const passed = dimensions.contained && !dimensions.overlap && dimensions.scrollWidth <= dimensions.width + 1;
        results.push({ connected, width, percent, passed, ...dimensions });
      }
    }
    // Confirm an enlarged-font wallet trigger actually opens the modal, then close it.
    await page.setViewportSize({ width: 320, height: 800 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Close wallet dialog", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  }
  const failed = results.filter((r) => !r.passed);
  if (failed.length) throw new Error("Header reflow failed: " + JSON.stringify(failed));
  return { passed: true, total: results.length, results, fixtureOnly: true };
}

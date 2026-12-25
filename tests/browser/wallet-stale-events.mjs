// Start Vite on 127.0.0.1:5188 as in the README. Use a fresh Playwright CLI session.
// playwright-cli -s=stale-events open about:blank
// playwright-cli -s=stale-events run-code --filename tests/browser/wallet-stale-events.mjs
// playwright-cli -s=stale-events close
// Expect passed: true and all three scenarios to pass.
async (page) => {
  const origin = "http://127.0.0.1:5188";
  page.setDefaultTimeout(5000);
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.origin === "https://fonts.googleapis.com") {
      return route.fulfill({ contentType: "text/css", body: "" });
    }
    if (url.origin !== "https://rpc-testnet.gokite.ai") return route.abort();
    const payload = request.postDataJSON();
    const reply = ({ id, method }) => {
      const values = { eth_chainId: "0x940", eth_call: "0x" + "1".padStart(64, "0") };
      if (!Object.hasOwn(values, method)) throw new Error("Unexpected public RPC: " + method);
      return { jsonrpc: "2.0", id, result: values[method] };
    };
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(reply) : reply(payload) });
  });

  await page.addInitScript(appOrigin => {
    if (location.origin !== appOrigin) return;
    localStorage.removeItem("kite-counter.wallet");
    const wallets = ["a", "b"].map(id => {
      const account = "0x" + id.repeat(40);
      const listeners = new Map();
      const provider = {
        on(event, callback) { listeners.set(event, callback); },
        removeListener(event, callback) {
          if (listeners.get(event) === callback) listeners.delete(event);
        },
        async request({ method }) {
          if (method === "eth_chainId") return "0x940";
          if (method === "eth_requestAccounts") return [account];
          if (method !== "eth_accounts") throw new Error("Unexpected wallet method: " + method);
          if (id === "b" && window.scenario === "pending") {
            await new Promise(resolve => { window.finishLookup = resolve; });
          }
          if (window.scenario === "failed") {
            window.queued = new Map(listeners);
            throw new Error("Account lookup failed");
          }
          return [account];
        },
      };
      const info = { uuid: id, name: "Wallet " + id, rdns: id + ".example" };
      return { info, provider, listeners };
    });
    window.wallets = wallets;
    window.addEventListener("eip6963:requestProvider", () => {
      for (const { info, provider } of wallets) {
        window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info, provider } }));
      }
    });
  }, origin);

  const button = name => page.getByRole("button", { name, exact: true });
  const results = [];
  for (const scenario of ["connected", "pending", "failed"]) {
    await page.goto(origin);
    await page.evaluate(value => { window.scenario = value; }, scenario);
    await button("Connect wallet").click();
    await button("Wallet a").click();

    if (scenario === "failed") {
      await button("Back to wallets").waitFor();
      const error = page.getByRole("alert").filter({ hasText: "Check that your wallet is unlocked" });
      await error.waitFor();
      // Flush a possible React update before checking that the original error survived.
      await page.evaluate(() => new Promise(resolve => {
        window.queued.get("disconnect")();
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }));
      results.push({ scenario, passed: await error.isVisible() });
      continue;
    }

    await button("Disconnect").waitFor();
    // Snapshot callbacks as a provider could do before queuing a notification.
    await page.evaluate(() => { window.queued = new Map(window.wallets[0].listeners); });
    await button("Disconnect").click();
    await button("Connect wallet").click();
    await button("Wallet b").click();
    if (scenario === "pending") {
      await page.waitForFunction(() => typeof window.finishLookup === "function");
      await page.evaluate(() => {
        window.queued.get("disconnect")();
        window.finishLookup();
      });
      await button("Done").or(button("Back to wallets")).waitFor();
    } else {
      await button("Done").waitFor();
      await page.evaluate(() => {
        window.queued.get("accountsChanged")([]);
        window.queued.get("chainChanged")("0x1");
      });
    }

    // Preference and listeners change synchronously, before React paints the dialog.
    const intact = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("kite-counter.wallet"));
      return saved?.account === "0x" + "b".repeat(40) && saved.key === "eip6963:b.example" &&
        window.wallets[0].listeners.size === 0 && window.wallets[1].listeners.size === 3;
    });
    if (!intact) {
      results.push({ scenario, passed: false });
      continue;
    }
    await button("Done").click();
    const enabled = await button("+1").isEnabled();
    await page.evaluate(() => window.wallets[1].listeners.get("chainChanged")("0x1"));
    await button("Connect wallet").waitFor();
    const cleared = await page.evaluate(() =>
      !localStorage.getItem("kite-counter.wallet") && window.wallets[1].listeners.size === 0);
    results.push({ scenario, passed: enabled && cleared && await button("+1").isDisabled() });
  }
  return { passed: results.every(result => result.passed), results };
}

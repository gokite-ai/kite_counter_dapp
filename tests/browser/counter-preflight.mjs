// Start Vite on 127.0.0.1:5188. Use a fresh Playwright CLI session.
// playwright-cli -s=preflight open about:blank
// playwright-cli -s=preflight run-code --filename tests/browser/counter-preflight.mjs
// playwright-cli -s=preflight close
async (page) => {
  const origin = "http://127.0.0.1:5188";
  const button = name => page.getByRole("button", { name, exact: true });
  const counter = page.getByRole("region", { name: "Counter" });
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  page.setDefaultTimeout(5_000);
  await page.clock.install();
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin === "https://fonts.googleapis.com") return route.fulfill({ contentType: "text/css", body: "" });
    if (url.origin !== "https://rpc-testnet.gokite.ai") return route.abort();
    const payload = route.request().postDataJSON();
    const answer = ({ method, id }) => {
      if (method !== "eth_chainId" && method !== "eth_call") throw new Error("Unexpected RPC: " + method);
      const result = method === "eth_chainId" ? "0x940" : "0x" + "7".padStart(64, "0");
      return { jsonrpc: "2.0", id, result };
    };
    return route.fulfill({ json: Array.isArray(payload) ? payload.map(answer) : answer(payload) });
  });
  await page.addInitScript(origin => {
    if (location.origin !== origin) return;
    localStorage.removeItem("kite-counter.wallet");
    const account = "0x" + "1".repeat(40);
    const listeners = new Map();
    window.sends = 0;
    window.ethereum = {
      on(event, fn) { listeners.set(event, fn); },
      removeListener(event, fn) { if (listeners.get(event) === fn) listeners.delete(event); },
      emit(event) { listeners.get(event)(); },
      async request({ method }) {
        if (method === "eth_sendTransaction") {
          window.sends++;
          return new Promise((_, reject) => {
            window.decline = () => reject({ code: 4001 });
          });
        }
        if (method === "eth_requestAccounts") return [account];
        if (method !== "eth_accounts" && method !== "eth_chainId") throw new Error("Unexpected method: " + method);
        const reply = method === "eth_accounts" ? [account] : "0x940";
        if (method !== window.stall) return reply;
        window.stall = null;
        return new Promise(resolve => { window.release = () => resolve(reply); });
      },
    };
  }, origin);

  const connect = async () => {
    for (const name of ["Connect wallet", "Browser wallet", "Done"]) await button(name).click();
  };
  const disconnect = async () => {
    await button("Connected wallet").click();
    await button("Disconnect").click();
  };
  const checkWrites = async enabled => {
    for (const name of ["+1", "−1"]) {
      check(await button(name).isEnabled() === enabled, "Unexpected write state for " + name);
    }
  };

  const scenarios = [
    ["eth_accounts", "timeout"],
    ["eth_chainId", "timeout"],
    ["eth_accounts", "disconnect"],
    ["eth_chainId", "chainChanged"],
  ];
  for (const [method, reason] of scenarios) {
    await page.goto(origin);
    await counter.getByText("7", { exact: true }).waitFor();
    await connect();
    await page.evaluate(method => { window.stall = method; }, method);
    await button("+1").click();
    await page.waitForFunction(() => !!window.release);
    await checkWrites(false);

    if (reason === "timeout") {
      await page.clock.fastForward(10_000);
      await counter.getByRole("alert").filter({ hasText: /timed out/i }).waitFor();
    } else {
      if (reason === "disconnect") await disconnect();
      else await page.evaluate(() => window.ethereum.emit("chainChanged"));
      // No clock advance or wallet reply is needed to release the old write.
      await counter.getByRole("status").waitFor({ state: "hidden" });
      await connect();
      check(await counter.getByText(/reconnect and try again/i).count() === 0, "Stale reconnect prompt");
    }
    await checkWrites(true);
    check(await page.evaluate(() => window.sends) === 0, "Submitted before retry");
    check(await counter.locator('a[href*="/tx/"]').count() === 0, "Invented a transaction link");
    check(await page.getByText("Recent Activity").count() === 0, "Recorded a preflight failure");

    // A retry is handed to the wallet. Neither a late lookup nor a disconnect
    // may unlock another write while that approval prompt is still pending.
    await button("−1").click();
    await page.waitForFunction(() => !!window.decline);
    await page.evaluate(() => window.release());
    await checkWrites(false);
    await disconnect();
    await connect();
    await page.clock.fastForward(60_000);
    await checkWrites(false);
    check(await counter.getByRole("alert").count() === 0, "Old preflight overwrote the retry");
    check(await page.evaluate(() => window.sends) === 1, "Duplicate wallet submission");
    await page.evaluate(() => window.decline());
    await counter.getByText("Transaction rejected in the wallet.", { exact: true }).waitFor();
    await checkWrites(true);
  }
  return { passed: true, total: scenarios.length };
}

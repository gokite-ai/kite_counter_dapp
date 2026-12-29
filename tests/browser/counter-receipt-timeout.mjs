// Start Vite on 127.0.0.1:5188 and use a fresh Playwright CLI session.
// playwright-cli -s=timeout open about:blank
// playwright-cli -s=timeout run-code --filename tests/browser/counter-receipt-timeout.mjs
// playwright-cli -s=timeout close
async (page) => {
  const origin = "http://127.0.0.1:5188";
  const hash = "0x" + "ab".repeat(32);
  const explorer = "https://testnet.kitescan.ai/tx/" + hash;
  const button = name => page.getByRole("button", { name, exact: true });
  const counter = page.getByRole("region", { name: "Counter" });
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
  };

  page.setDefaultTimeout(5000);
  await page.clock.install();
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin === "https://fonts.googleapis.com") return route.fulfill({ contentType: "text/css", body: "" });
    return route.abort();
  });
  await page.addInitScript(({ origin, hash }) => {
    if (location.origin !== origin) return;
    localStorage.removeItem("kite-counter.wallet");
    const account = "0x" + "1".repeat(40);
    window.sends = 0;
    window.ethereum = {
      async request({ method }) {
        if (method === "eth_chainId") return "0x940";
        if (method === "eth_accounts" || method === "eth_requestAccounts") return [account];
        if (method !== "eth_sendTransaction") throw new Error("Unexpected wallet call: " + method);
        window.sends++;
        return hash;
      },
    };

    const fetch = window.fetch.bind(window);
    window.lookups = [];
    window.stalled = [];
    window.fetch = async (url, init) => {
      if (new URL(url, location.href).origin !== "https://rpc-testnet.gokite.ai") return fetch(url, init);
      const payload = JSON.parse(typeof init.body === "string" ? init.body : new TextDecoder().decode(init.body));
      let hold = false;
      const answer = ({ id, method, params }) => {
        let result;
        if (method === "eth_chainId") result = "0x940";
        else if (method === "eth_call") result = "0x" + (window.lookups.length >= 3 ? "8" : "7").padStart(64, "0");
        else if (method === "eth_getTransactionReceipt") {
          window.lookups.push(params[0]);
          hold = window.lookups.length <= 2;
          result = {
            transactionHash: hash, transactionIndex: "0x0", blockNumber: "0x2",
            blockHash: "0x" + "cd".repeat(32), from: account, contractAddress: null,
            to: "0x67924334CAC5f87ce009FF0568E01930a74A1aEA",
            gasUsed: "0x6500", cumulativeGasUsed: "0x6500", effectiveGasPrice: "0x1",
            logs: [], logsBloom: "0x" + "00".repeat(256), status: hold ? "0x0" : "0x1",
          };
        } else throw new Error("Unexpected RPC: " + method);
        return { jsonrpc: "2.0", id, result };
      };
      const response = Response.json(Array.isArray(payload) ? payload.map(answer) : answer(payload));
      if (hold) {
        const { signal } = init;
        const read = response.arrayBuffer.bind(response);
        response.arrayBuffer = () => {
          const stalled = { signal };
          window.stalled.push(stalled);
          if (!window.honorAbort) {
            // An uncooperative transport can still deliver a late revert.
            return new Promise(resolve => { stalled.release = () => resolve(read()); });
          }

          // Headers have arrived. Abort the stream while the browser is reading its body.
          const stream = new ReadableStream({
            start(controller) {
              signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
            },
          });
          return new Response(stream).arrayBuffer().catch(error => {
            // Browsers can surface a stream failure as TypeError instead of AbortError.
            stalled.rejectedOnAbort = signal.aborted;
            throw error;
          });
        };
      }
      return response;
    };
  }, { origin, hash });

  async function recover(honorAbort) {
    await page.goto(origin);
    await page.evaluate(value => { window.honorAbort = value; }, honorAbort);
    await counter.getByText("7", { exact: true }).waitFor();
    await button("Connect wallet").click();
    await button("Browser wallet").click();
    await button("Done").click();
    await button("+1").click();

    for (const [index, timeout] of [[1, 60_000], [2, 10_000]]) {
      await page.waitForFunction(n => window.stalled.length === n, index);
      await counter.getByText(/Broadcast/).waitFor();
      await page.clock.fastForward(timeout);
      await button("Check status").waitFor();
      await page.waitForFunction(n => window.stalled[n - 1].signal.aborted, index);
      if (honorAbort) {
        await page.waitForFunction(n => window.stalled[n - 1].rejectedOnAbort, index);
      }
      await counter.getByText(/Confirmation unavailable/).waitFor();
      check(await button("+1").isDisabled() && await button("−1").isDisabled(), "Write lock released on timeout");
      check(await counter.locator('a[href="' + explorer + '"]').count() === 1, "Lost the original hash");
      check(await page.getByText("Recent Activity").count() === 0, "Premature activity");
      // Exercise the in-flight guard before React renders the pending state.
      await button("Check status").evaluate(el => { el.click(); el.click(); });
    }

    await counter.getByText("Transaction confirmed", { exact: true }).waitFor();
    await counter.getByText("8", { exact: true }).waitFor();
    check(await page.evaluate(() => window.lookups.length) === 3, "Retry did not finish independently");
    if (!honorAbort) await page.evaluate(() => window.stalled.forEach(({ release }) => release()));
    await page.clock.fastForward(65_000);
    await page.getByText("Confirmed", { exact: true }).waitFor();
    check(await counter.getByText("Transaction confirmed", { exact: true }).isVisible(), "Late receipt won");
    check(await button("+1").isEnabled() && await button("−1").isEnabled(), "Writes still locked");
    check(await page.locator('a[href="' + explorer + '"]').count() === 2, "Expected status and one activity");
    const { sends, lookups } = await page.evaluate(() => ({ sends: window.sends, lookups: window.lookups }));
    check(sends === 1 && lookups.length === 3 && lookups.every(value => value === hash), "Duplicate send or wrong lookup");
    return { sends, lookups: lookups.length };
  }

  const aborted = await recover(true);
  const late = await recover(false);
  return { passed: true, aborted, late };
}

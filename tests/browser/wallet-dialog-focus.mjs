// Start Vite on 127.0.0.1:5188, then run in a fresh Playwright CLI session:
// playwright-cli -s=wallet-focus open about:blank
// playwright-cli -s=wallet-focus run-code --filename tests/browser/wallet-dialog-focus.mjs
// playwright-cli -s=wallet-focus close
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
    const restore = new URLSearchParams(location.search).get("restore");
    window.prompts = [];
    const wallets = ["a", "b"].map(id => ({
      info: { uuid: id, name: "Wallet " + id, rdns: id + ".example" },
      provider: {
        async request({ method }) {
          if (method === "eth_chainId") return "0x940";
          if (method === "eth_accounts" && restore && id === "a") {
            await new Promise(resolve => { window.finishRestore = resolve; });
            if (restore === "empty") return [];
          }
          if (method === "eth_accounts") return ["0x" + id.repeat(40)];
          if (method !== "eth_requestAccounts") throw new Error("Unexpected wallet method: " + method);
          window.prompts.push(id);
          if (window.prompts.length === 1) {
            await new Promise(resolve => { window.decline = resolve; });
            throw Object.assign(new Error("Declined"), { code: 4001 });
          }
          return ["0x" + id.repeat(40)];
        },
      },
    }));
    window.announce = detail => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
    if (restore) {
      localStorage.setItem("kite-counter.wallet", JSON.stringify({
        key: "eip6963:a.example", account: "0x" + "a".repeat(40),
      }));
      window.addEventListener("eip6963:requestProvider", () => window.announce(wallets[1]));
      window.announceSaved = () => window.announce(wallets[0]);
    } else if (location.search === "?legacy") {
      window.ethereum = wallets[1].provider;
      window.announceReplacement = () => window.announce(wallets[0]);
    } else {
      window.addEventListener("eip6963:requestProvider", () => wallets.forEach(window.announce));
    }
  }, origin);

  const button = name => page.getByRole("button", { name, exact: true });
  const expectFocus = async name => {
    await button(name).waitFor();
    if (!await button(name).evaluate(node => node === document.activeElement)) {
      throw new Error("Expected keyboard focus on " + name);
    }
  };
  const prompts = () => page.evaluate(() => window.prompts.join(","));
  const enter = () => page.keyboard.press("Enter");
  const decline = async name => {
    await page.getByText("Waiting for " + name, { exact: true }).waitFor();
    await page.evaluate(() => window.decline());
    await expectFocus("Back to wallets");
  };

  await page.goto(origin);
  await button("Connect wallet").press("Enter");
  await button("Wallet b").waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expectFocus("Wallet b");
  // Use real keystrokes from here on. Locator.press() would silently refocus the target.
  await enter();
  await decline("Wallet b");
  await enter();
  await expectFocus("Wallet b");
  if (await prompts() !== "b") throw new Error("Returning to the picker requested access");
  await enter();
  await page.getByText("Wallet b connected", { exact: true }).waitFor();
  const retry = await prompts();
  if (retry !== "b,b") throw new Error("Expected exactly one retry of Wallet b");

  // An EIP-6963 announcement can replace the legacy option while the failure is visible.
  await page.goto(origin + "/?legacy");
  await button("Connect wallet").press("Enter");
  await button("Browser wallet").press("Enter");
  await decline("Browser wallet");
  await page.evaluate(() => window.announceReplacement());
  await enter();
  await button("Wallet a").waitFor();
  await expectFocus("Close wallet dialog");
  await enter();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await expectFocus("Connect wallet");
  await enter();
  await expectFocus("Close wallet dialog");
  if (await prompts() !== "b") throw new Error("Requested access to a replacement wallet");

  // A late saved wallet can remove the focused Back button without the user pressing it.
  for (const restore of ["success", "empty"]) {
    await page.goto(origin + "/?restore=" + restore);
    await button("Connect wallet").press("Enter");
    await button("Wallet b").press("Enter");
    await decline("Wallet b");
    await page.evaluate(() => window.announceSaved());
    await page.waitForFunction(() => typeof window.finishRestore === "function");
    await button("Back to wallets").waitFor({ state: "detached" });
    await expectFocus("Close wallet dialog");

    await page.evaluate(() => window.finishRestore());
    if (restore === "success") await page.getByText("Wallet a connected", { exact: true }).waitFor();
    else await button("Wallet a").waitFor();
    await expectFocus("Close wallet dialog");
    await enter();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await expectFocus(restore === "success" ? "Connected wallet" : "Connect wallet");
    if (await prompts() !== "b") throw new Error("Silent restore requested wallet access");
  }
  return { passed: true, retry, missingWallet: "closed without another request", restore: ["success", "empty"] };
}

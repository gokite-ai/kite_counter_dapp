import assert from "node:assert/strict";
import test from "node:test";
import { KITE_TESTNET_CHAIN_ID, KITE_TESTNET_PARAMS, KITESCAN_EXPLORER_URL } from "./kite-network.js";
import { selectKiteNetwork } from "./wallet-session.js";

// 原版反例会尝试改写共享对象；每项结束都恢复原引用和值，避免污染后续控制用例。
async function withDefaults(run) {
  const references = { ...KITE_TESTNET_PARAMS };
  const before = structuredClone(KITE_TESTNET_PARAMS);
  try {
    await run(before);
  } finally {
    for (const [key, value] of Object.entries(before.nativeCurrency)) {
      Reflect.set(references.nativeCurrency, key, value);
    }
    for (const name of ["rpcUrls", "blockExplorerUrls"]) {
      if (!Object.isFrozen(references[name])) {
        references[name].splice(0, references[name].length, ...before[name]);
      }
    }
    for (const [key, value] of Object.entries(references)) Reflect.set(KITE_TESTNET_PARAMS, key, value);
  }
}

test("network_policy_rejects_shared_chain_identity_replacement", () => withDefaults((before) => {
  Reflect.set(KITE_TESTNET_PARAMS, "chainId", "0x1");
  Reflect.set(KITE_TESTNET_PARAMS, "chainName", "Another network");
  assert.deepEqual(KITE_TESTNET_PARAMS, before);
}));

test("network_policy_retains_native_currency_metadata", () => withDefaults((before) => {
  Reflect.set(KITE_TESTNET_PARAMS.nativeCurrency, "decimals", 6);
  Reflect.set(KITE_TESTNET_PARAMS.nativeCurrency, "symbol", "OTHER");
  Reflect.set(KITE_TESTNET_PARAMS.nativeCurrency, "name", "Other currency");
  assert.deepEqual(KITE_TESTNET_PARAMS, before);
}));

test("network_policy_cannot_redirect_or_replace_shared_endpoint_lists", () => withDefaults((before) => {
  for (const name of ["rpcUrls", "blockExplorerUrls"]) {
    const list = KITE_TESTNET_PARAMS[name];
    Reflect.set(list, "0", "https://example.invalid/changed");
    Reflect.defineProperty(list, String(list.length), { value: "https://example.invalid/extra", configurable: true });
    Reflect.set(KITE_TESTNET_PARAMS, name, []);
  }
  assert.deepEqual(KITE_TESTNET_PARAMS, before);
}));

test("network_policy_mutation_cannot_redefine_wallet_selection_success", () => withDefaults(async () => {
  // 模拟provider修改传入的共享策略；错误链不能通过随后同一个expected值检查。
  let switches = 0;
  const provider = {
    async request({ method, params }) {
      if (method === "wallet_switchEthereumChain") {
        if (++switches === 1) throw Object.assign(new Error("Unknown chain"), { code: 4902 });
        return null;
      }
      if (method === "wallet_addEthereumChain") {
        assert.equal(params[0], KITE_TESTNET_PARAMS);
        Reflect.set(params[0], "chainId", "0x1");
        return null;
      }
      assert.equal(method, "eth_chainId");
      return "0x1";
    },
  };
  await assert.rejects(selectKiteNetwork(provider, KITE_TESTNET_PARAMS), /Kite AI Testnet was not selected/);
}));

test("network_policy_keeps_exact_add_switch_and_json_transport_values", () => withDefaults(async (before) => {
  const calls = [];
  let switches = 0;
  const provider = {
    async request(input) {
      calls.push(JSON.parse(JSON.stringify(input)));
      if (input.method === "wallet_switchEthereumChain" && ++switches === 1) throw Object.assign(new Error("Unknown chain"), { code: 4902 });
      return input.method === "eth_chainId" ? before.chainId : null;
    },
  };
  await selectKiteNetwork(provider, KITE_TESTNET_PARAMS);
  assert.equal(KITE_TESTNET_CHAIN_ID, 2368);
  assert.equal(KITESCAN_EXPLORER_URL, "https://testnet.kitescan.ai");
  assert.deepEqual(before, {
    chainId: "0x940",
    chainName: "Kite AI Testnet",
    nativeCurrency: { name: "KITE", symbol: "KITE", decimals: 18 },
    rpcUrls: ["https://rpc-testnet.gokite.ai/"],
    blockExplorerUrls: ["https://testnet.kitescan.ai/"],
  });
  assert.deepEqual(calls, [
    { method: "wallet_switchEthereumChain", params: [{ chainId: before.chainId }] },
    { method: "wallet_addEthereumChain", params: [before] },
    { method: "wallet_switchEthereumChain", params: [{ chainId: before.chainId }] },
    { method: "eth_chainId" },
  ]);
}));

test("network_policy_allows_consumer_owned_json_copies", () => withDefaults((before) => {
  const owned = JSON.parse(JSON.stringify(KITE_TESTNET_PARAMS));
  owned.chainId = "0x1";
  owned.nativeCurrency.decimals = 6;
  owned.rpcUrls.push("https://example.invalid/owned");
  owned.blockExplorerUrls[0] = "https://example.invalid/owned";
  assert.notDeepEqual(owned, before);
  assert.deepEqual(KITE_TESTNET_PARAMS, before);
}));

test("network_policy_resists_prototype_and_descriptor_tampering", () => withDefaults((before) => {
  const inherited = Object.create(KITE_TESTNET_PARAMS);
  Reflect.set(inherited, "chainId", "0x1");
  Reflect.set(inherited, "chainName", "Inherited network");
  assert.deepEqual(KITE_TESTNET_PARAMS, before);

  for (const name of ["rpcUrls", "blockExplorerUrls"]) {
    const list = KITE_TESTNET_PARAMS[name];
    Reflect.defineProperty(list, "length", { value: 0, configurable: true });
    Reflect.defineProperty(list, "0", { value: "https://example.invalid/tampered", configurable: true });
  }
  Reflect.defineProperty(KITE_TESTNET_PARAMS, "chainId", { value: "0x1", configurable: true });
  assert.deepEqual(KITE_TESTNET_PARAMS, before);
}));

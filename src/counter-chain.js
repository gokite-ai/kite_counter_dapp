import { Contract, FetchRequest, Interface, JsonRpcProvider, isHexString } from "ethers";
import counterAbi from "../abis/Counter.json" with { type: "json" };
import { KITE_TESTNET_CHAIN_ID, KITE_TESTNET_PARAMS } from "./kite-network.js";
import { getWalletAccess } from "./wallet-session.js";

export const counterAddress = "0x67924334CAC5f87ce009FF0568E01930a74A1aEA";
const abi = new Interface(counterAbi);

const rpcTimeout = 10_000;
const pollingTimeout = 60_000;

// ethers destroys queued requests, but an HTTP response body can still be in flight.
class ReceiptProvider extends JsonRpcProvider {
  #requests = new Set();

  async _send(payload) {
    const request = this._getConnection();
    request.body = payload;
    this.#requests.add(request);
    try {
      const response = await request.send();
      response.assertOk();
      const result = response.bodyJson;
      return Array.isArray(result) ? result : [result];
    } finally {
      this.#requests.delete(request);
    }
  }

  destroy() {
    for (const request of this.#requests) request.cancel();
    super.destroy();
  }
}

async function lookupReceipt(request, hash, poll, signal) {
  if (signal.aborted) return null;
  // A stalled batch can also hold ethers' network check. Isolate each watch or manual
  // check so a retry and the counter's Sync button never depend on the old batch.
  const provider = new ReceiptProvider(request, KITE_TESTNET_CHAIN_ID);
  const timeout = poll ? pollingTimeout : rpcTimeout;
  const deadline = Date.now() + timeout;
  let stop;
  const stopped = new Promise(resolve => { stop = () => resolve(null); });
  signal.addEventListener("abort", stop);
  const timer = setTimeout(stop, timeout);
  let retry;

  async function check() {
    while (!provider.destroyed && Date.now() < deadline) {
      try {
        const receipt = await provider.getTransactionReceipt(hash);
        if (provider.destroyed || Date.now() >= deadline) return null;
        if (receipt && (typeof receipt.hash !== "string" || receipt.hash.toLowerCase() !== hash.toLowerCase())) {
          throw new Error("RPC receipt does not match the submitted transaction.");
        }
        if (receipt || !poll) return receipt;
      } catch (error) {
        if (!poll) throw error;
        // Transient RPC errors do not establish the transaction outcome.
      }
      if (provider.destroyed || Date.now() >= deadline) return null;
      await new Promise(resolve => { retry = setTimeout(resolve, 3_000); });
    }
    return null;
  }

  try {
    return await Promise.race([check(), stopped]);
  } finally {
    clearTimeout(timer);
    clearTimeout(retry);
    signal.removeEventListener("abort", stop);
    provider.destroy();
  }
}

export function createCounterReader() {
  const request = new FetchRequest(KITE_TESTNET_PARAMS.rpcUrls[0]);
  request.timeout = rpcTimeout;
  const provider = new JsonRpcProvider(request, KITE_TESTNET_CHAIN_ID);
  const counter = new Contract(counterAddress, abi, provider);
  const controller = new AbortController();
  return {
    readCount: () => counter.getCount(),
    waitForReceipt: (hash) => lookupReceipt(request, hash, true, controller.signal),
    getReceipt: (hash) => lookupReceipt(request, hash, false, controller.signal),
    close: () => {
      controller.abort();
      provider.destroy();
    },
  };
}

export async function sendCounterTransaction(session, action) {
  const { provider, account } = session;
  const activeAccount = await getWalletAccess(provider, KITE_TESTNET_PARAMS.chainId);
  if (!session.isActive() || activeAccount !== account) {
    throw new Error("Wallet account or network changed. Reconnect and try again.");
  }
  let hash;
  try {
    hash = await provider.request({
      method: "eth_sendTransaction",
      params: [{ from: account, to: counterAddress, chainId: KITE_TESTNET_PARAMS.chainId, data: abi.encodeFunctionData(action), value: "0x0" }],
    });
  } catch (error) {
    if (error?.code === 4001) throw error;
    // 请求已交给钱包：响应失败不能证明未广播，重试前必须核对原操作。
    throw Object.assign(new Error("The wallet did not confirm the submission outcome. Check its activity before retrying.", { cause: error }), { transactionUncertain: true });
  }
  if (!isHexString(hash, 32)) {
    throw Object.assign(new Error("The wallet did not return a transaction hash. Check its activity before retrying."), { transactionUncertain: true });
  }
  return hash;
}

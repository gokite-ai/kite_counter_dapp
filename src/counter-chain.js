import { Contract, FetchRequest, Interface, JsonRpcProvider, isHexString } from "ethers";
import counterAbi from "../abis/Counter.json" with { type: "json" };
import { KITE_TESTNET_CHAIN_ID, KITE_TESTNET_PARAMS } from "./kite-network.js";
import { getWalletAccess } from "./wallet-session.js";

export const counterAddress = "0x67924334CAC5f87ce009FF0568E01930a74A1aEA";
const abi = new Interface(counterAbi);

async function waitForReceipt(getReceipt, isClosed) {
  const deadline = Date.now() + 60_000;
  while (!isClosed() && Date.now() < deadline) {
    try {
      const receipt = await getReceipt();
      if (isClosed() || Date.now() >= deadline) return null;
      if (receipt) return receipt;
    } catch {
      // Transient RPC errors do not establish the transaction outcome.
    }
    const remaining = deadline - Date.now();
    if (remaining > 0 && !isClosed()) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(3_000, remaining)));
    }
  }
  return null;
}

export function createCounterReader() {
  const request = new FetchRequest(KITE_TESTNET_PARAMS.rpcUrls[0]);
  request.timeout = 10_000;
  const provider = new JsonRpcProvider(request, KITE_TESTNET_CHAIN_ID);
  const counter = new Contract(counterAddress, abi, provider);
  let closed = false;
  const getReceipt = async (hash) => {
    const receipt = await provider.getTransactionReceipt(hash);
    // RPC 返回的成功回执必须属于本次广播；其他交易的结果不能释放当前写入锁。
    if (receipt && (typeof receipt.hash !== "string" || receipt.hash.toLowerCase() !== hash.toLowerCase())) {
      throw new Error("RPC receipt does not match the submitted transaction.");
    }
    return receipt;
  };
  return {
    readCount: () => counter.getCount(),
    waitForReceipt: (hash) => waitForReceipt(() => getReceipt(hash), () => closed),
    getReceipt,
    close: () => {
      closed = true;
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

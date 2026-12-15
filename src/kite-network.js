export const KITE_TESTNET_CHAIN_ID = 2368;
export const KITESCAN_EXPLORER_URL = "https://testnet.kitescan.ai";

// 默认策略由连接检查和counter reader共用，不能随钱包参数引用或调用方修改而漂移。
export const KITE_TESTNET_PARAMS = Object.freeze({
  chainId: `0x${KITE_TESTNET_CHAIN_ID.toString(16)}`,
  chainName: "Kite AI Testnet",
  nativeCurrency: Object.freeze({ name: "KITE", symbol: "KITE", decimals: 18 }),
  rpcUrls: Object.freeze(["https://rpc-testnet.gokite.ai/"]),
  blockExplorerUrls: Object.freeze([`${KITESCAN_EXPLORER_URL}/`]),
});

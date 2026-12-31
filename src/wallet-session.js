// One monotonically increasing revision invalidates asynchronous work after a
// wallet change or a newer counter operation.
export function createRevisionGuard() {
  let revision = 0;
  let controller = new AbortController();
  return {
    capture: () => revision,
    get signal() { return controller.signal; },
    invalidate() {
      const previous = controller;
      controller = new AbortController();
      revision++;
      previous.abort();
      return revision;
    },
    isCurrent: (captured) => captured === revision,
  };
}

// Chain IDs are JSON-RPC quantities, not coercible JavaScript values.
function matchesChainId(value, expected) {
  return typeof value === 'string' && /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/.test(value) &&
    BigInt(value) === BigInt(expected);
}

export async function ensureKiteNetwork(provider, params, isCurrent = () => true) {
  if (!isCurrent()) return;
  const chainId = await provider.request({ method: 'eth_chainId' });
  if (!isCurrent()) return;
  if (!matchesChainId(chainId, params.chainId)) {
    await selectKiteNetwork(provider, params, isCurrent);
  }
}

// EIP-3085 does not promise that adding a chain selects it.
export async function selectKiteNetwork(ethereum, params, isCurrent = () => true) {
  const switchChain = () => ethereum.request({
    method: 'wallet_switchEthereumChain',
    params: [{ chainId: params.chainId }],
  });
  if (!isCurrent()) return;
  try {
    await switchChain();
  } catch (error) {
    if (!isCurrent()) return;
    if (error?.code !== 4902) throw error;
    await ethereum.request({ method: 'wallet_addEthereumChain', params: [params] });
    if (!isCurrent()) return;
    await switchChain();
  }
  if (!isCurrent()) return;
  const selected = await ethereum.request({ method: 'eth_chainId' });
  if (!isCurrent()) return;
  if (!matchesChainId(selected, params.chainId)) {
    throw new Error('Kite AI Testnet was not selected.');
  }
}

const storageKey = "kite-counter.wallet";

export function getAnnouncedWallet(detail) {
  const { info, provider } = detail ?? {};
  if (!info || typeof provider?.request !== "function") return null;
  const { uuid, name, rdns, icon } = info;
  if (typeof uuid !== "string" || !uuid || typeof name !== "string" || !name.trim() ||
      typeof rdns !== "string" || !rdns) return null;
  // Wallet artwork is untrusted. Load only bounded, self-contained images.
  const embeddedIcon = typeof icon === "string" && icon.length <= 128 * 1024 && (
    /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[a-z0-9+/]+={0,2}$/i.test(icon) ||
    /^data:image\/svg\+xml(?:;charset=utf-8)?,%3c/i.test(icon)
  );
  return { id: uuid, name, key: "eip6963:" + rdns, provider, icon: embeddedIcon ? icon : null };
}

export function findSavedWallet(wallets, preference) {
  if (!preference) return null;
  const matches = wallets.filter((wallet) => wallet.key === preference.key);
  return matches.length === 1 ? matches[0] : null;
}

export function getWalletPreference(storage) {
  try {
    const preference = JSON.parse(storage().getItem(storageKey));
    return typeof preference?.key === "string" && typeof preference?.account === "string" ? preference : null;
  } catch {
    return null;
  }
}

export function saveWalletPreference(storage, preference) {
  try {
    if (preference) storage().setItem(storageKey, JSON.stringify(preference));
    else storage().removeItem(storageKey);
  } catch {
    // Wallet connection still works when storage is blocked.
  }
}

function sameChainId(actual, expected) {
  const isQuantity = (value) => typeof value === "string" && /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/.test(value);
  // 钱包链ID须是规范十六进制量；数字转换会接受异常类型，也会合并超过安全整数的不同链。
  return isQuantity(actual) && isQuantity(expected) && actual.toLowerCase() === expected.toLowerCase();
}

export async function getWalletAccess(provider, chainId) {
  const [accounts, network] = await Promise.all([
    provider.request({ method: "eth_accounts" }),
    provider.request({ method: "eth_chainId" }),
  ]);
  const account = accounts?.[0];
  if (!matchesChainId(network, chainId) || typeof account !== "string" ||
      !/^0x[0-9a-f]{40}$/i.test(account)) return null;
  return account.toLowerCase();
}


// Invalidate a pending attempt before releasing its busy flag. A late
// completion must not release a newer attempt or remove its listeners.
export function cancelPendingConnection(guard, busy, removeListeners) {
  if (!busy.current) return false;
  guard.invalidate();
  busy.current = false;
  removeListeners.current?.();
  removeListeners.current = null;
  return true;
}

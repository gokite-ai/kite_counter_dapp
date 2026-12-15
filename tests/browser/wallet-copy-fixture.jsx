// 仅替换剪贴板和会话输入；实际渲染主应用使用的钱包弹窗，不连接钱包或RPC。
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import WalletDialog from "../../src/components/WalletDialog";

const root = createRoot(document.getElementById("root"));
const accountA = "0x" + "a".repeat(40);
const accountB = "0x" + "b".repeat(40);
let options = { session: { account: accountA, name: "Fixture wallet A" }, mode: "pending" };
const pending = [];
window.__walletCopyWrites = [];
window.__walletCopyErrors = [];
window.__walletCopyDisconnects = 0;
window.__walletCopyConnects = 0;
window.__walletCopyReady = false;
window.addEventListener("unhandledrejection", event => {
  window.__walletCopyErrors.push(String(event.reason));
  event.preventDefault();
});
window.addEventListener("error", event => {
  window.__walletCopyErrors.push(String(event.error || event.message));
  event.preventDefault();
});
function installClipboard() {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: options.mode === "missing" ? undefined : {
    writeText(text) {
      window.__walletCopyWrites.push(text);
      if (options.mode === "throw") throw new Error("fixture-only clipboard permission detail");
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    },
  } });
}
export function Probe() {
  useEffect(() => {
    window.__walletCopyReady = true;
    return () => { window.__walletCopyReady = false; };
  }, []);
  return <WalletDialog wallets={[]} session={options.session} connecting={false} error=""
    connect={async () => { window.__walletCopyConnects++; }}
    disconnect={() => { window.__walletCopyDisconnects++; window.__renderWalletCopy({ session: null }); }} />;
}
window.__renderWalletCopy = (changes = {}) => {
  options = { ...options, ...changes };
  installClipboard();
  flushSync(() => root.render(<StrictMode><Probe /></StrictMode>));
};
window.__replaceWalletCopySession = (kind = "b") => {
  window.__renderWalletCopy({session: {account: kind === "same" ? accountA : accountB, name: "New fixture session"}});
};
window.__settleWalletCopy = (index = 0, reject = false) => {
  if (!pending[index]) throw new Error("Missing pending wallet clipboard write");
  if (reject) pending[index].reject(new Error("fixture-only clipboard permission detail"));
  else pending[index].resolve();
};
window.__settleAllWalletCopies = () => pending.forEach(item => item.resolve());
window.__unmountWalletCopy = () => flushSync(() => root.unmount());
window.__renderWalletCopy();

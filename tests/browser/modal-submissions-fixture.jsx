// 只驱动已导出的两个组件；回调完全本地，不接钱包、合约或公共RPC。
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import BatchIncrementModal from "../../src/components/BatchIncrementModal";
import ResetConfirmSlider from "../../src/components/ResetConfirmSlider";

const root = createRoot(document.getElementById("root"));
const pending = [];
let options = { kind: new URLSearchParams(location.search).get("kind") || "batch", isOpen: true, mode: "pending" };
window.__modalEvents = [];
window.__modalUnhandled = [];
window.__modalReady = false;
window.addEventListener("unhandledrejection", event => {
  window.__modalUnhandled.push(String(event.reason));
  // 保留真实未处理拒绝的观察结果，避免浏览器默认日志把它误算成夹具崩溃。
  event.preventDefault();
});

function recordModalEvent(event) {
  window.__modalEvents.push(event);
}

function createFixtureCallbackError() {
  return new Error("fixture-only callback detail");
}

function onClose() {
  recordModalEvent({ type: "close" });
  window.__renderModal({ isOpen: false });
}

function onAction(count) {
  recordModalEvent({ type: "action", count: count ?? null });
  if (options.mode === "throw") throw createFixtureCallbackError();
  return new Promise((resolve, reject) => pending.push({ resolve, reject }));
}

export function Probe() {
  useEffect(() => {
    window.__modalReady = true;
    return () => { window.__modalReady = false; };
  }, []);
  return <div id="modal-host">{options.kind === "batch"
    ? <BatchIncrementModal isOpen={options.isOpen} onClose={onClose} onConfirmBatch={onAction} />
    : <ResetConfirmSlider isOpen={options.isOpen} onClose={onClose} onConfirmReset={onAction} />}</div>;
}

window.__renderModal = (changes = {}) => {
  options = { ...options, ...changes };
  flushSync(() => root.render(<StrictMode><Probe /></StrictMode>));
};
window.__settleModal = (index = 0, reject = false) => {
  if (!pending[index]) throw new Error("Missing pending fixture callback");
  if (reject) pending[index].reject(createFixtureCallbackError());
  else pending[index].resolve();
};
window.__unmountModal = () => flushSync(() => root.unmount());
window.__renderModal();

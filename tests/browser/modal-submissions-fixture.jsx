// 只驱动已导出的两个组件；回调完全本地，不接钱包、合约或公共RPC。
/**
 * Browser fixture for the batch increment and reset confirmation modals.
 *
 * It mounts the real exported components with local, wallet-free callbacks so
 * browser tests can drive open/close, pending, rejected, and throwing action
 * flows. Configure it through the `kind` (`batch` or `reset`) and `mode`
 * (`pending` or `throw`) URL query parameters.
 *
 * Test hooks exposed on `window`:
 * - `__modalEvents`: ordered `close` / `action` callback events.
 * - `__modalUnhandled`: strings from unhandled promise rejections.
 * - `__modalReady`: whether the probe is mounted.
 * - `__renderModal(changes)`: merge options and re-render synchronously.
 * - `__settleModal(index, reject)`: resolve or reject a pending action callback.
 * - `__unmountModal()`: unmount the React root synchronously.
 */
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

/** Record a close request and hide the currently mounted modal. */
function onClose() {
  window.__modalEvents.push({ type: "close" });
  window.__renderModal({ isOpen: false });
}

/**
 * Record an action callback and either throw immediately (`throw` mode) or
 * return a promise that tests can settle through `window.__settleModal`.
 *
 * @param {number | undefined} count Optional count supplied by the modal.
 * @returns {Promise<void> | undefined} Pending promise in `pending` mode.
 */
function onAction(count) {
  window.__modalEvents.push({ type: "action", count: count ?? null });
  if (options.mode === "throw") throw new Error("fixture-only callback detail");
  return new Promise((resolve, reject) => pending.push({ resolve, reject }));
}

/** Mounts the selected modal and marks the fixture ready while mounted. */
export function Probe() {
  useEffect(() => {
    window.__modalReady = true;
    return () => { window.__modalReady = false; };
  }, []);
  return <div id="modal-host">{options.kind === "batch"
    ? <BatchIncrementModal isOpen={options.isOpen} onClose={onClose} onConfirmBatch={onAction} />
    : <ResetConfirmSlider isOpen={options.isOpen} onClose={onClose} onConfirmReset={onAction} />}</div>;
}

/**
 * Merge option overrides and synchronously re-render the fixture.
 *
 * @param {{ kind?: "batch" | "reset", isOpen?: boolean, mode?: "pending" | "throw" }} [changes]
 */
window.__renderModal = (changes = {}) => {
  options = { ...options, ...changes };
  flushSync(() => root.render(<StrictMode><Probe /></StrictMode>));
};
/**
 * Settle a pending action callback by index.
 *
 * @param {number} [index=0] Index into the pending callback queue.
 * @param {boolean} [reject=false] Reject instead of resolve when true.
 */
window.__settleModal = (index = 0, reject = false) => {
  if (!pending[index]) throw new Error("Missing pending fixture callback");
  if (reject) pending[index].reject(new Error("fixture-only callback detail"));
  else pending[index].resolve();
};
window.__unmountModal = () => flushSync(() => root.unmount());
window.__renderModal();

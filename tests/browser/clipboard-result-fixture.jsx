// 真实React组件配合本地延迟剪贴板；不读取系统剪贴板、钱包或公共RPC。
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import CopyAddressTooltip from "../../src/components/CopyAddressTooltip";

const root = createRoot(document.getElementById("root"));
const pending = [];
const timers = [];
const nativeSetTimeout = window.setTimeout.bind(window);
const nativeClearTimeout = window.clearTimeout.bind(window);
let options = { text: "0x" + "a".repeat(40), mode: "pending" };
window.__copyWrites = [];
window.__copyErrors = [];
window.__copySubmits = 0;
window.__copyReady = false;

// 只控制组件既有1800ms提示计时器，避免用真实等待证明异步起算点。
window.setTimeout = (callback, delay, ...args) => {
  if (delay !== 1800) return nativeSetTimeout(callback, delay, ...args);
  const timer = { id: 1_000_000 + timers.length, callback: () => callback(...args), active: true };
  timers.push(timer);
  return timer.id;
};
window.clearTimeout = id => {
  const timer = timers.find(item => item.id === id);
  if (timer) timer.active = false;
  else nativeClearTimeout(id);
};
window.__copyActiveTimers = () => timers.filter(timer => timer.active).length;
window.__fireCopyTimer = (index = 0, force = false) => {
  const timer = timers[index];
  if (!timer) throw new Error("Missing fixture timer");
  if (!timer.active && !force) return;
  timer.active = false;
  timer.callback();
};
window.addEventListener("unhandledrejection", event => {
  window.__copyErrors.push(String(event.reason));
  event.preventDefault();
});
window.addEventListener("error", event => {
  window.__copyErrors.push(String(event.error || event.message));
  event.preventDefault();
});

function installClipboard() {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: options.mode === "missing" ? undefined : {
    writeText(text) {
      window.__copyWrites.push(text);
      if (options.mode === "throw") throw new Error("fixture-only clipboard permission detail");
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    },
  } });
}

export function Probe() {
  useEffect(() => {
    window.__copyReady = true;
    return () => { window.__copyReady = false; };
  }, []);
  return <form onSubmit={event => { event.preventDefault(); window.__copySubmits++; }}>
    <div id="copy-host"><CopyAddressTooltip text={options.text} /></div>
  </form>;
}
window.__renderCopy = (changes = {}) => {
  options = { ...options, ...changes };
  installClipboard();
  flushSync(() => root.render(<StrictMode><Probe /></StrictMode>));
};
window.__settleCopy = (index = 0, reject = false) => {
  if (!pending[index]) throw new Error("Missing pending clipboard write");
  if (reject) pending[index].reject(new Error("fixture-only clipboard permission detail"));
  else pending[index].resolve();
};
window.__unmountCopy = () => flushSync(() => root.unmount());
window.__renderCopy();

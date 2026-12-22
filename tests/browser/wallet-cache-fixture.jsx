// 真实React Hook配合可拒绝访问的浏览器存储；不连接钱包、不调用RPC或创建授权。
import { Component, StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useWalletSession } from "../../src/hooks/useWalletSession";

const key = "kite_counter_wallet_session";
const native = window.localStorage;
const get = native.getItem.bind(native);
const set = native.setItem.bind(native);
const remove = native.removeItem.bind(native);
const root = createRoot(document.getElementById("root"));
let mode = new URLSearchParams(location.search).get("mode") || "normal";
const initial = new URLSearchParams(location.search).get("cached");
remove(key);
if (initial !== null) set(key, initial);
window.__cacheReady = false;
window.__cacheError = null;
window.__cacheCurrent = null;

Object.defineProperty(window, "localStorage", {
  configurable: true,
  get() {
    if (mode === "blocked-getter") throw new DOMException("Fixture storage denied", "SecurityError");
    return {
      getItem(name) {
        if (mode === "read-and-remove-denied") throw new DOMException("Fixture read denied", "SecurityError");
        return get(name);
      },
      setItem(name, value) {
        if (mode === "quota") throw new DOMException("Fixture quota exceeded", "QuotaExceededError");
        set(name, value);
      },
      removeItem(name) {
        if (mode === "remove-denied" || mode === "read-and-remove-denied") throw new DOMException("Fixture removal denied", "SecurityError");
        remove(name);
      },
    };
  },
});

export class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error: String(error) }; }
  componentDidCatch(error) {
    window.__cacheError = String(error);
    window.__cacheReady = true;
  }
  render() { return this.state.error ? <output id="cache-error">{this.state.error}</output> : <Probe />; }
}

export function Probe() {
  const session = useWalletSession();
  window.__cacheCurrent = session;
  useEffect(() => { window.__cacheReady = true; }, []);
  return <output id="cache-state">{JSON.stringify(session.session)}</output>;
}

window.__setCacheMode = value => { mode = value; };
window.__readNativeCache = () => get(key);
window.__cacheStorage = () => {
  try {
    return { accessible: true, storage: window.localStorage, error: null };
  } catch (caught) {
    return { accessible: false, storage: null, error: String(caught) };
  }
};
window.__unmountCache = () => flushSync(() => root.unmount());
window.__actCache = (action, address) => {
  let error = null;
  try {
    flushSync(() => {
      if (action === "save") window.__cacheCurrent.saveSession(address);
      else window.__cacheCurrent.clearSession();
    });
  } catch (caught) { error = String(caught); }
  return { error, session: window.__cacheCurrent?.session, cached: get(key), boundary: window.__cacheError };
};
flushSync(() => root.render(<StrictMode><Boundary /></StrictMode>));

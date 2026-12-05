// 真实组件只记录本地回调；不创建会话授权、不接钱包或RPC。
import { Component, StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import SessionExpiryCountdown from "../../src/components/counter/SessionExpiryCountdown";

const root = createRoot(document.getElementById("root"));
const params = new URLSearchParams(window.location.search);
let options = {
  durationSeconds: Number(params.get("duration") ?? 2),
  strict: params.get("strict") !== "0",
  callbacks: params.get("callbacks") !== "0",
  label: "original",
};
window.__expiryCalls = [];
window.__expiryReady = false;

export class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error: error.message }; }
  render() {
    return this.state.error ? <output id="expiry-error">{this.state.error}</output> : <Probe />;
  }
}

export function Probe() {
  const { durationSeconds, label, callbacks } = options;
  useEffect(() => {
    window.__expiryReady = true;
    return () => { window.__expiryReady = false; };
  }, []);
  const record = (kind, remaining) => window.__expiryCalls.push({ kind, remaining, label, time: performance.now() });
  return <div id="expiry-host"><SessionExpiryCountdown durationSeconds={durationSeconds}
    onExpire={callbacks ? () => record("expire", 0) : undefined}
    onWarn={callbacks ? remaining => record("warn", remaining) : undefined} /></div>;
}

window.__renderExpiry = (changes = {}) => {
  options = { ...options, ...changes };
  flushSync(() => root.render(options.strict ? <StrictMode><Boundary /></StrictMode> : <Boundary />));
};
window.__flushExpiry = () => flushSync(() => {});
window.__unmountExpiry = () => flushSync(() => root.unmount());
window.__renderExpiry();

// 真实React18组件；只记录刷新回调，不读取RPC或连接钱包。
import { Component, StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import AutoRefreshTimer from "../../src/components/AutoRefreshTimer";

const root = createRoot(document.getElementById("root"));
const params = new URLSearchParams(window.location.search);

function readInitialOptions() {
  return {
    intervalMs: params.has("interval") ? Number(params.get("interval")) : undefined,
    label: "original",
    strict: params.get("strict") !== "0",
  };
}

let options = readInitialOptions();
window.__timerCalls = [];
window.__timerReady = false;

export class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error: error.message }; }
  render() {
    return this.state.error ? <output id="timer-error">{this.state.error}</output> : <Probe />;
  }
}

export function Probe() {
  const { intervalMs, label } = options;
  useEffect(() => {
    window.__timerReady = true;
    return () => { window.__timerReady = false; };
  }, []);
  return <div id="timer-host"><AutoRefreshTimer intervalMs={intervalMs} onRefresh={() => {
    window.__timerCalls.push({ label, time: performance.now() });
  }} /></div>;
}

function renderTimer(changes = {}) {
  options = { ...options, ...changes };
  flushSync(() => root.render(options.strict ? <StrictMode><Boundary /></StrictMode> : <Boundary />));
}

window.__renderTimer = renderTimer;
window.__flushTimer = () => flushSync(() => {});
window.__unmountTimer = () => flushSync(() => root.unmount());
window.__renderTimer();

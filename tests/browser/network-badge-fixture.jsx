// 挂载真实Badge，集成场景接入同一候选中的真实Hook；RPC只由浏览器夹具回应。
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import NetworkIndicatorBadge from "../../src/components/NetworkIndicatorBadge";
import { useNetworkHealthIndicator } from "../../src/hooks/useNetworkHealthIndicator";

const DEFAULT_ENDPOINT = "https://health-a.invalid";
const root = createRoot(document.getElementById("root"));
let endpoint = DEFAULT_ENDPOINT;
window.__badgeReady = false;
window.__badgeHealth = null;
window.__badgeEndpoint = endpoint;

export function Probe() {
  const health = useNetworkHealthIndicator(endpoint, 1000);
  useEffect(() => { window.__badgeHealth = health; window.__badgeReady = true; }, [health]);
  return <div id="badge-host"><NetworkIndicatorBadge health={health} /></div>;
}

window.__renderBadge = (props = {}) => {
  flushSync(() => root.render(<div id="badge-host"><NetworkIndicatorBadge {...props} /></div>));
  window.__badgeReady = true;
};
window.__renderBadgeProbe = (value = DEFAULT_ENDPOINT) => {
  endpoint = typeof value === "string" && value.trim() ? value.trim() : DEFAULT_ENDPOINT;
  window.__badgeEndpoint = endpoint;
  flushSync(() => root.render(<Probe />));
};
window.__unmountBadge = () => flushSync(() => root.unmount());
if (new URLSearchParams(location.search).get("mode") === "live") window.__renderBadgeProbe();
else window.__renderBadge();

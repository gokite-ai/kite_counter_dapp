// 只挂载真实Hook；测试通过浏览器边界控制RPC回应，不连接钱包。
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { useNetworkHealthIndicator } from "../../src/hooks/useNetworkHealthIndicator";

const root = createRoot(document.getElementById("root"));
let probeEndpoint = "https://health-a.invalid";
let probeInterval = 1000;

export function Probe() {
  const health = useNetworkHealthIndicator(probeEndpoint, probeInterval);
  useEffect(() => { window.__healthObservations.push(health); }, [health]);
  return <output id="health">{JSON.stringify(health)}</output>;
}

window.__healthObservations = [];
window.__renderHealth = (endpoint = "https://health-a.invalid", interval = 1000) => {
  probeEndpoint = endpoint;
  probeInterval = interval;
  root.render(<Probe />);
};
window.__unmountHealth = () => root.unmount();
window.__renderHealth();

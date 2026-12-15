// 实际React18 StrictMode Hook；所有操作只计算本地预览，不调用钱包/RPC或估算真实Gas。
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useBatchCounterSimulation } from "../../src/hooks/useBatchCounterSimulation";

const root = createRoot(document.getElementById("root"));
let initialCount = 0;
window.__batchReady = false;
window.__batchCurrent = null;

export function Probe() {
  const batch = useBatchCounterSimulation(initialCount);
  window.__batchCurrent = batch;
  window.__batchReady = true;
  return <output id="batch-preview">{JSON.stringify(batch.simulation)}</output>;
}

window.__renderBatch = value => {
  initialCount = value;
  flushSync(() => root.render(<StrictMode><Probe /></StrictMode>));
};
window.__actBatch = actions => {
  flushSync(() => {
    for (const [action, delta] of actions) {
      if (action === "clear") window.__batchCurrent.clearSteps();
      else window.__batchCurrent.addStep(action, delta);
    }
  });
};
window.__unmountBatch = () => flushSync(() => root.unmount());
window.__renderBatch(0);

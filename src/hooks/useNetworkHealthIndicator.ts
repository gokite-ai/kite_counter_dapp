import { useState, useEffect } from 'react';

export type NetworkStatus = 'optimal' | 'degraded' | 'offline';

export interface NetworkHealthState {
  status: NetworkStatus;
  latencyMs: number;
  /** 最近一次真实探测完成时间；0表示尚无观察，不能当作已确认离线或正常。 */
  lastChecked: number;
}

export function useNetworkHealthIndicator(
  rpcEndpoint: string = 'https://rpc-testnet.gokite.ai',
  checkIntervalMs: number = 15000
): NetworkHealthState {
  const [health, setHealth] = useState<NetworkHealthState>({
    status: 'offline',
    latencyMs: 0,
    lastChecked: 0,
  });

  useEffect(() => {
    let disposed = false;
    let activeController: AbortController | null = null;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    // 新地址尚未响应时，不能沿用上个地址的成功证据。
    setHealth({ status: 'offline', latencyMs: 0, lastChecked: 0 });

    const checkPing = async () => {
      // 慢请求不叠加轮询；八秒期限覆盖响应头和JSON正文读取。
      if (disposed || activeController) return;
      const controller = new AbortController();
      activeController = controller;
      const start = performance.now();
      timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(rpcEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
          signal: controller.signal,
          cache: 'no-store',
          redirect: 'error',
        });
        if (!response.ok) throw new Error('RPC HTTP failure');
        const payload = await response.json();
        controller.signal.throwIfAborted();
        if (!payload || Array.isArray(payload) || payload.jsonrpc !== '2.0' ||
            payload.id !== 1 || 'error' in payload || typeof payload.result !== 'string' ||
            !/^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/.test(payload.result)) {
          throw new Error('Invalid RPC block response');
        }
        const latency = Math.round(performance.now() - start);
        if (!disposed) setHealth({
          status: latency < 350 ? 'optimal' : 'degraded',
          latencyMs: latency,
          lastChecked: Date.now(),
        });
      } catch {
        controller.abort();
        if (!disposed) setHealth({ status: 'offline', latencyMs: 0, lastChecked: Date.now() });
      } finally {
        clearTimeout(timeout);
        activeController = null;
      }
    };

    void checkPing();
    const interval = setInterval(checkPing, checkIntervalMs);
    return () => {
      // 网络回应即使迟到，旧地址或已卸载组件也不能再发布状态。
      disposed = true;
      clearInterval(interval);
      clearTimeout(timeout);
      activeController?.abort();
    };
  }, [rpcEndpoint, checkIntervalMs]);

  return health;
}

export default useNetworkHealthIndicator;

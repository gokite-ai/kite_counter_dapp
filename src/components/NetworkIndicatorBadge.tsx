import React from 'react';
import type { NetworkHealthState } from '../hooks/useNetworkHealthIndicator';

interface NetworkIndicatorBadgeProps {
  chainId?: number;
  chainName?: string;
  latencyMs?: number;
  /** Hook的完成观测优先于旧latency参数；lastChecked=0必须显示未检查。 */
  health?: NetworkHealthState;
}

function isLatency(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export const NetworkIndicatorBadge: React.FC<NetworkIndicatorBadgeProps> = ({
  chainId = 2368,
  chainName = 'Kite Testnet',
  latencyMs,
  health,
}) => {
  let status: 'unobserved' | 'offline' | 'optimal' | 'degraded' = 'unobserved';
  let observedLatency: number | undefined;
  if (health !== undefined) {
    // 失败或未完成的真实观测不能回退到一个看似成功的旧延迟参数。
    if (health && Number.isSafeInteger(health.lastChecked) && health.lastChecked > 0) {
      if (health.status === 'offline') status = 'offline';
      else if ((health.status === 'optimal' || health.status === 'degraded') && isLatency(health.latencyMs)) {
        status = health.status;
        observedLatency = health.latencyMs;
      }
    }
  } else if (isLatency(latencyMs)) {
    // 兼容调用方显式提供的延迟与原300ms阈值；不再为省略值捏造120ms。
    status = latencyMs < 300 ? 'optimal' : 'degraded';
    observedLatency = latencyMs;
  }
  const label = status === 'unobserved' ? 'Not checked' : status === 'offline' ? 'Offline' : `${observedLatency}ms`;
  const indicator = status === 'optimal' ? 'bg-emerald-400 animate-pulse'
    : status === 'degraded' ? 'bg-amber-400'
    : status === 'offline' ? 'bg-red-400' : 'bg-neutral-500';

  return (
    <div role="status" aria-label={`${chainName} (${chainId}): ${status}, ${label}`} className="inline-flex items-center gap-2 rounded-full border border-neutral-800 bg-neutral-900/80 px-3 py-1 text-xs">
      <span className={`h-2 w-2 rounded-full ${indicator}`} />
      <span className="font-medium text-neutral-200">{chainName}</span>
      <span className="font-mono text-[10px] text-neutral-400">({chainId}) &bull; {label}</span>
    </div>
  );
};

export default NetworkIndicatorBadge;

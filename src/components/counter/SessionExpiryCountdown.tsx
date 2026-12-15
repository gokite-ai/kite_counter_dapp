import React, { useState, useEffect, useRef } from 'react';

export interface SessionExpiryCountdownProps {
  durationSeconds?: number;
  onExpire?: () => void;
  onWarn?: (secondsRemaining: number) => void;
}

export const SessionExpiryCountdown: React.FC<SessionExpiryCountdownProps> = ({
  durationSeconds = 300,
  onExpire,
  onWarn,
}) => {
  if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 0 || !Number.isSafeInteger(durationSeconds * 1000)) {
    throw new RangeError('Session duration must be a non-negative safe integer representable in milliseconds');
  }
  const [secondsRemaining, setSecondsRemaining] = useState<number>(durationSeconds);
  const callbacks = useRef({ onExpire, onWarn });

  // 回调换身份只更新已提交的处理函数，不延长当前会话的到期时间。
  useEffect(() => {
    callbacks.current = { onExpire, onWarn };
  }, [onExpire, onWarn]);

  useEffect(() => {
    let disposed = false;
    let warned = false;
    const deadline = performance.now() + durationSeconds * 1000;
    let timer: ReturnType<typeof setTimeout>;
    setSecondsRemaining(durationSeconds);

    const tick = () => {
      if (disposed) return;
      // 用单调时间追赶本地余量，不把浏览器暂停时间排除在倒计时之外。
      const remainingMs = Math.max(0, deadline - performance.now());
      const remaining = Math.ceil(remainingMs / 1000);
      setSecondsRemaining(remaining);
      if (remaining === 0) {
        // 此轮到期后不再排任务；回调在React状态更新之外执行，不受updater重放影响。
        callbacks.current.onExpire?.();
        return;
      }
      const nextBoundary = remainingMs - (remaining - 1) * 1000;
      timer = setTimeout(tick, Math.min(1000, Math.max(1, nextBoundary)));
      if (!warned && remaining <= 60) {
        warned = true;
        // 延迟恢复可能跨过60秒，告警报告当前余量，且同轮最多一次。
        callbacks.current.onWarn?.(remaining);
      }
    };

    // 包括零秒到期也放到计时事件，StrictMode首次effect清理可取消其待执行回调。
    timer = setTimeout(tick, 0);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [durationSeconds]);

  const minutes = Math.floor(secondsRemaining / 60);
  const seconds = secondsRemaining % 60;
  const isExpiringSoon = secondsRemaining <= 60;

  return (
    <div
      className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-xs transition-colors ${
        isExpiringSoon
          ? 'border-rose-800 bg-rose-950/60 text-rose-300'
          : 'border-neutral-800 bg-neutral-900/60 text-neutral-300'
      }`}
    >
      <div className="flex items-center space-x-2">
        <span
          className={`h-2 w-2 rounded-full ${
            isExpiringSoon ? 'bg-rose-500 animate-ping' : 'bg-emerald-400'
          }`}
        />
        <span>Session Auth TTL:</span>
      </div>
      <span className="font-mono font-bold tracking-wider">
        {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
      </span>
    </div>
  );
};

export default SessionExpiryCountdown;

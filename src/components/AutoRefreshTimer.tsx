import React, { useState, useEffect, useRef } from 'react';

export const AutoRefreshTimer: React.FC<{ onRefresh: () => void; intervalMs?: number }> = ({ onRefresh, intervalMs = 10000 }) => {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new RangeError('Refresh interval must be finite and positive');
  }
  const [progress, setProgress] = useState(100);
  const callback = useRef(onRefresh);

  // 回调身份变化只更新已提交的回调，不重启当前倒计时。
  useEffect(() => {
    callback.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    let disposed = false;
    let deadline = performance.now() + intervalMs;
    let timer: ReturnType<typeof setTimeout>;
    setProgress(100);

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const expired = now >= deadline;
      // 浏览器暂停后只刷新一次，不补发所有错过的轮次。
      if (expired) deadline = now + intervalMs;
      const remaining = Math.max(0, deadline - now);
      setProgress(Math.min(100, Math.max(0, remaining / intervalMs * 100)));
      timer = setTimeout(tick, Math.min(200, Math.max(1, remaining)));
      // 外部回调在计时事件中执行；React状态更新保持纯函数，避免StrictMode重复调用。
      if (expired) callback.current();
    };

    timer = setTimeout(tick, Math.min(200, Math.max(1, intervalMs)));
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [intervalMs]);

  return (
    <div className="w-full bg-neutral-800 rounded-full h-1 overflow-hidden">
      <div className="bg-cyan-500 h-1 transition-all duration-200" style={{ width: `${progress}%` }} />
    </div>
  );
};

export default AutoRefreshTimer;

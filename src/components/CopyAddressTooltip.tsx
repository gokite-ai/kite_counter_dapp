import React, { useLayoutEffect, useRef, useState } from 'react';

type CopyView = { active: boolean; timer?: ReturnType<typeof setTimeout> };

export const CopyAddressTooltip: React.FC<{ text: string }> = ({ text }) => {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const currentView = useRef<CopyView>({ active: false });

  useLayoutEffect(() => {
    // 地址切换或卸载会使旧提示失效，但不能取消浏览器已经接收的剪贴板写入。
    const view: CopyView = { active: true };
    currentView.current = view;
    setStatus('idle');
    return () => {
      view.active = false;
      if (view.timer !== undefined) clearTimeout(view.timer);
    };
  }, [text]);

  const handleCopy = async () => {
    const view = currentView.current;
    if (inFlight.current || !view.active) return;
    inFlight.current = true;
    setPending(true);
    setStatus('idle');
    if (view.timer !== undefined) clearTimeout(view.timer);
    try {
      // 只有浏览器确认写入成功后才显示“已复制”，权限拒绝与API缺失统一提示失败。
      await navigator.clipboard.writeText(text);
      if (!view.active) return;
      setStatus('copied');
      view.timer = setTimeout(() => {
        if (view.active) setStatus('idle');
      }, 1800);
    } catch {
      if (view.active) setStatus('failed');
    } finally {
      inFlight.current = false;
      // 旧地址结果不能更新新提示；写入结束后仍须释放当前地址的复制按钮。
      if (currentView.current.active) setPending(false);
    }
  };

  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={handleCopy}
        disabled={pending}
        aria-busy={pending}
        className="inline-flex items-center gap-1 rounded bg-neutral-800 px-2 py-0.5 text-[11px] text-neutral-300 hover:bg-neutral-700 transition disabled:opacity-50"
      >
        <span aria-live="polite">{pending ? 'Copying…' : status === 'copied' ? '✓ Copied' : 'Copy'}</span>
      </button>
      {status === 'failed' && <span role="alert" className="text-xs text-red-600">Unable to copy. Please copy the address manually.</span>}
    </span>
  );
};

export default CopyAddressTooltip;

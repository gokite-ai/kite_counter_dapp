import { useLayoutEffect, useRef, useState } from 'react';

/** 同一组件只允许一个待完成操作；关闭弹窗只撤销展示回调，不取消外部交易。 */
export function useModalSubmission(isOpen: boolean, onClose: () => void) {
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<symbol | null>(null);
  const revision = useRef(0);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    revision.current += 1;
    setFailed(false);
    return () => {
      mounted.current = false;
      revision.current += 1;
    };
  }, [isOpen]);

  const submit = async (action: () => Promise<void>) => {
    if (!isOpen || !mounted.current || pending.current !== null) return false;
    const request = Symbol('modal submission');
    const startedAt = revision.current;
    pending.current = request;
    setFailed(false);
    setSubmitting(true);
    const isCurrent = () => mounted.current && revision.current === startedAt;
    try {
      await action();
      // 较早弹窗的结果不得关闭重开的弹窗，也不得在卸载后调用父组件。
      if (isCurrent()) onClose();
    } catch {
      // 不透传可能带有RPC或钱包内部信息的异常；失败也不代表交易未广播。
      if (isCurrent()) setFailed(true);
    } finally {
      if (pending.current === request) {
        pending.current = null;
        if (mounted.current) setSubmitting(false);
      }
    }
    return isCurrent();
  };

  return { submitting, failed, submit };
}

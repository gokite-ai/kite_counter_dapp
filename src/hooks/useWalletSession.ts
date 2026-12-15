import { useState, useEffect, useCallback } from 'react';

const SESSION_KEY = 'kite_counter_wallet_session';

export interface WalletSessionData {
  /** 调用方提供的地址展示元数据；缓存不证明钱包当前已连接或授权。 */
  address: string;
  /** 本地记录连接操作的Unix毫秒时间，不用于判断链上权限或会话有效期。 */
  connectedAt: number;
}

function isSessionData(value: unknown): value is WalletSessionData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Partial<WalletSessionData>;
  return typeof data.address === 'string' && Number.isSafeInteger(data.connectedAt)
    && (data.connectedAt as number) >= 0;
}

function removeCachedSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // 存储策略也可能禁止删除；清理失败不能再次逃出effect或清除回调。
  }
}

export function useWalletSession() {
  const [session, setSession] = useState<WalletSessionData | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isSessionData(parsed)) {
          setSession({ address: parsed.address, connectedAt: parsed.connectedAt });
        } else {
          removeCachedSession();
        }
      }
    } catch {
      removeCachedSession();
    }
  }, []);

  const saveSession = useCallback((address: string) => {
    const data: WalletSessionData = { address, connectedAt: Date.now() };
    setSession(data);
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(data));
    } catch {
      // quota或访问限制只影响下次恢复；本次挂载仍保留调用方的展示状态。
    }
  }, []);

  const clearSession = useCallback(() => {
    setSession(null);
    removeCachedSession();
  }, []);

  return { session, saveSession, clearSession };
}

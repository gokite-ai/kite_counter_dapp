import React, { useState, useEffect } from 'react';

export type ThemeMode = 'dark' | 'light' | 'system';

function readSavedTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem('kite_theme');
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch {
    // 浏览器可能禁止访问偏好存储；本页仍按默认主题工作。
  }
  return 'dark';
}

export const ThemeToggle: React.FC = () => {
  const [theme, setTheme] = useState<ThemeMode>(readSavedTheme);

  useEffect(() => {
    const media = theme === 'system' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    // 恢复偏好、手动切换及系统变更共用同一处DOM同步，按钮状态与页面保持一致。
    // 缺少媒体查询API时沿用默认深色，但不覆盖用户保存的Auto选项。
    const applyTheme = () => document.documentElement.classList.toggle(
      'dark', theme === 'dark' || (theme === 'system' && (media?.matches ?? true)),
    );
    applyTheme();
    if (!media) return;
    media.addEventListener('change', applyTheme);
    // 离开Auto或卸载后不再让旧系统订阅改写当前页面。
    return () => media.removeEventListener('change', applyTheme);
  }, [theme]);

  const switchTheme = (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    try {
      window.localStorage.setItem('kite_theme', nextTheme);
    } catch {
      // 保存失败仅影响下次打开页面，不阻止当前选择立即生效。
    }
  };

  return (
    <div className="flex items-center rounded-lg border border-neutral-800 bg-neutral-900/60 p-1 text-xs">
      <button
        type="button"
        onClick={() => switchTheme('dark')}
        className={`px-2 py-1 rounded transition ${theme === 'dark' ? 'bg-neutral-800 text-neutral-100 font-bold' : 'text-neutral-400 hover:text-neutral-200'}`}
      >
        Dark
      </button>
      <button
        type="button"
        onClick={() => switchTheme('light')}
        className={`px-2 py-1 rounded transition ${theme === 'light' ? 'bg-neutral-800 text-neutral-100 font-bold' : 'text-neutral-400 hover:text-neutral-200'}`}
      >
        Light
      </button>
      <button
        type="button"
        onClick={() => switchTheme('system')}
        className={`px-2 py-1 rounded transition ${theme === 'system' ? 'bg-neutral-800 text-neutral-100 font-bold' : 'text-neutral-400 hover:text-neutral-200'}`}
      >
        Auto
      </button>
    </div>
  );
};

export default ThemeToggle;

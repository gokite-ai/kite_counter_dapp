// 使用真实React组件和本地媒体/偏好存储，避免触碰浏览器的个人设置或钱包。
import { Component, StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import ThemeToggle from "../../src/components/ThemeToggle";

const params = new URLSearchParams(location.search);
const THEME_STORAGE_KEY = "kite_theme";
let saved = params.get("saved");
const listeners = new Set();
const media = {
  matches: params.get("media") === "dark",
  media: "(prefers-color-scheme: dark)",
  addEventListener(type, listener) { if (type === "change") listeners.add(listener); },
  removeEventListener(type, listener) { if (type === "change") listeners.delete(listener); },
};
window.__themeReady = false;
window.__themeErrors = [];
window.__themeWrites = [];
window.__themeListeners = () => listeners.size;
window.__themeSaved = () => saved;
window.__changeThemeMedia = dark => {
  media.matches = dark;
  for (const listener of [...listeners]) listener({ matches: dark });
};
const assertThemeKey = key => {
  if (key !== THEME_STORAGE_KEY) throw new Error("Unexpected storage key");
};
Object.defineProperty(window,"localStorage",{configurable:true,get() {
  if (params.has("getDenied")) throw new Error("fixture-only storage read denied");
  return {
    getItem(key) { assertThemeKey(key); return saved; },
    setItem(key,value) {
      assertThemeKey(key);
      if (params.has("setDenied")) throw new Error("fixture-only storage write denied");
      saved = value;
      window.__themeWrites.push(value);
    },
  };
}});
window.matchMedia = params.has("noMedia") ? undefined : query => {
  if (query !== media.media) throw new Error("Unexpected media query");
  return media;
};
document.documentElement.classList.toggle("dark",params.get("initial") === "dark");
window.addEventListener("error",event => { window.__themeErrors.push(String(event.error || event.message)); event.preventDefault(); });
window.addEventListener("unhandledrejection",event => { window.__themeErrors.push(String(event.reason)); event.preventDefault(); });

// 原组件effect崩溃作为业务反例保存，不能误报为浏览器夹具启动失败。
class ThemeBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { window.__themeErrors.push(String(error)); }
  render() { return this.state.failed ? <p id="theme-failed">Theme component failed</p> : <ThemeToggle />; }
}
export function Probe() {
  useEffect(() => {
    window.__themeReady = true;
    return () => { window.__themeReady = false; };
  },[]);
  return <div id="theme-host"><ThemeBoundary /></div>;
}
const root = createRoot(document.getElementById("root"));
flushSync(() => root.render(<StrictMode><Probe /></StrictMode>));
window.__unmountTheme = () => flushSync(() => root.unmount());

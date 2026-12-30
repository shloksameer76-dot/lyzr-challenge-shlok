"use client";
import { Icon } from "./icons";
/** The choice is kept in a cookie so the page arrives in the right colours. */
export function ThemeSwitch() {
  const flip = () => {
    const h = document.documentElement, t = h.dataset.theme === "light" ? "dark" : "light";
    h.dataset.theme = t; document.cookie = `theme=${t}; path=/; max-age=31536000; samesite=lax`;
  };
  return <button type="button" className="icon-btn" aria-label="Switch between dark and light" title="Dark or light" onClick={flip}><Icon name="sun" /></button>;
}

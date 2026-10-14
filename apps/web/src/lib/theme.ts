import { useSyncExternalStore } from "react";

/** Tema escolhido; sem escolha guardada, segue o tema do telemóvel/computador. */
type Choice = "light" | "dark" | null;
const KEY = "familia:tema";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

function stored(): Choice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

function resolve(): "light" | "dark" {
  const c = stored();
  return c ?? (media().matches ? "dark" : "light");
}

/** Aplica o tema em <html> (as cores estão em index.css) e na barra do browser no telemóvel. */
function apply() {
  const theme = resolve();
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#131512" : "#f7f5f0");
  listeners.forEach((l) => l());
}

// sem escolha guardada, acompanha mudanças do tema do sistema
media().addEventListener("change", () => stored() === null && apply());
apply();

export function setTheme(theme: "light" | "dark") {
  try {
    localStorage.setItem(KEY, theme);
  } catch {}
  apply();
}

export function useTheme() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    resolve,
  );
}

import { useSyncExternalStore } from "react";
import { getPreference, setPreference, subscribePreferences } from "./preferences";

/** Tema escolhido (guardado nas preferências); sem escolha, segue o tema do telemóvel/computador. */
const media = () => window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

function resolve(): "light" | "dark" {
  return getPreference("theme") ?? (media().matches ? "dark" : "light");
}

/** Aplica o tema em <html> (as cores estão em index.css) e na barra do browser no telemóvel. */
function apply() {
  const theme = resolve();
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#131512" : "#f7f5f0");
  listeners.forEach((l) => l());
}

// sem escolha guardada, acompanha mudanças do tema do sistema
media().addEventListener("change", () => !getPreference("theme") && apply());
// a escolha pode chegar da conta (outro dispositivo) depois de a app abrir
subscribePreferences(apply);
apply();

export function setTheme(theme: "light" | "dark") {
  setPreference("theme", theme);
}

export function useTheme() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    resolve,
  );
}

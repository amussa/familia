import { Moon, Sun } from "lucide-react";
import { setTheme, useTheme } from "../lib/theme";

/** Alterna entre modo claro e escuro. */
export function ThemeToggle() {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  const label = next === "dark" ? "Modo escuro" : "Modo claro";
  return (
    <button
      onClick={() => setTheme(next)}
      title={label}
      aria-label={label}
      className="h-9 w-9 shrink-0 grid place-items-center rounded-xl text-muted hover:text-ink hover:bg-ink/5 cursor-pointer"
    >
      {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}

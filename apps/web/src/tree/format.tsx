import { ArrowLeftRight, ArrowUpDown } from "lucide-react";
import { cx } from "../components/ui";
import { setPreference, usePreference } from "../lib/preferences";
import type { LayoutMode } from "./layout";

/** Formatos de visualização da árvore. */
export const FORMATS = {
  // cada geração numa linha, casais e irmãos lado a lado
  horizontal: { label: "Formato horizontal", icon: ArrowLeftRight, mode: { couplesVertical: false, leavesVertical: false } },
  // casais e irmãos sem descendência empilhados: árvore mais estreita
  vertical: { label: "Formato vertical", icon: ArrowUpDown, mode: { couplesVertical: true, leavesVertical: true } },
} satisfies Record<string, { label: string; icon: typeof ArrowLeftRight; mode: LayoutMode }>;
export type Format = keyof typeof FORMATS;

/** Formato de quem ainda não escolheu nenhum. */
export const DEFAULT_FORMAT: Format = "vertical";

/** Formato escolhido, guardado nas preferências da conta. */
export function useFormat() {
  const format = usePreference("format") ?? DEFAULT_FORMAT;
  const set = (f: Format) => setPreference("format", f);
  return [format, set] as const;
}

/** Dois botões só com ícone (↔ / ↕), para ocupar o mínimo no cabeçalho. */
export function FormatToggle({ value, onChange }: { value: Format; onChange: (f: Format) => void }) {
  return (
    <div className="flex shrink-0 rounded-lg border border-line bg-card p-0.5" role="group" aria-label="Formato da árvore">
      {(Object.keys(FORMATS) as Format[]).map((f) => {
        const Icon = FORMATS[f].icon;
        return (
          <button
            key={f}
            onClick={() => onChange(f)}
            title={FORMATS[f].label}
            aria-label={FORMATS[f].label}
            aria-pressed={f === value}
            className={cx(
              "h-7 w-7 grid place-items-center rounded-md cursor-pointer transition-colors",
              f === value ? "bg-brand text-white" : "text-muted hover:text-ink hover:bg-paper",
            )}
          >
            <Icon size={15} />
          </button>
        );
      })}
    </div>
  );
}

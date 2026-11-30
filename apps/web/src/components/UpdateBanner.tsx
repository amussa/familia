import { RefreshCw } from "lucide-react";
import { reloadNow, useUpdateReady } from "../lib/update";

/** «Há uma versão nova»: só quando a app não pôde recarregar sozinha (havia uma janela aberta ou texto escrito). */
export function UpdateBanner() {
  const ready = useUpdateReady();
  if (!ready) return null;
  return (
    <div className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.5rem)] z-[60] flex justify-center px-3 pointer-events-none">
      <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-line bg-card pl-4 pr-1.5 py-1.5 shadow-lg text-sm">
        <span>Há uma versão nova da app</span>
        <button
          onClick={reloadNow}
          className="flex items-center gap-1.5 rounded-full bg-brand text-white font-medium px-3 h-8 hover:bg-brand/90 cursor-pointer"
        >
          <RefreshCw size={14} strokeWidth={2.5} />
          Atualizar
        </button>
      </div>
    </div>
  );
}

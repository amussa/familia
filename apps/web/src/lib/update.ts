import { useSyncExternalStore } from "react";

/**
 * Versão nova da app depois de um deploy. A app no ecrã principal do iPhone fica dias aberta em memória,
 * e quem a usa só via as novidades depois de a fechar à mão.
 *
 * Ao abrir, ao voltar à app e de 30 em 30 minutos com ela à frente, compara o script desta página com o
 * da página no servidor. Se mudou, recarrega logo, mas só quando não se perde nada: sem janelas abertas,
 * sem texto escrito e sem alterações a gravar. Se não der, mostra o aviso «Há uma versão nova» e recarrega
 * quando a app sair do ecrã (ou quando se toca em «Atualizar»).
 */

const EVERY = 30 * 60_000;
// no máximo uma verificação por minuto (voltar à app várias vezes seguidas)
const GAP = 60_000;
// versão para a qual já se recarregou: se depois disso continuar a antiga, não insiste (fica o aviso)
const TRIED = "familia:versao-tentada";

let ready = false;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => (listeners.add(cb), () => void listeners.delete(cb));
/** Há uma versão nova e não foi possível recarregar sozinha: mostrar o aviso. */
export const useUpdateReady = () => useSyncExternalStore(subscribe, () => ready);

/** Script principal desta página (`/assets/index-…js`); em desenvolvimento não há. */
const mine = () => document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute("src") ?? null;

async function latest() {
  try {
    const res = await fetch("/", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.text()).match(/<script[^>]*\ssrc="(\/assets\/[^"]+\.js)"/)?.[1] ?? null;
  } catch {
    return null; // sem rede: fica para a próxima
  }
}

/** Alguém está a meio de alguma coisa que um recarregamento perderia. */
function editing() {
  if (document.querySelector('[role="dialog"]')) return true;
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  return [...fields].some((f) => !["hidden", "checkbox", "radio", "range", "button", "submit"].includes(f.type) && f.value.trim() !== "");
}

let saving: () => boolean = () => false;
let target: string | null = null;
let lastCheck = 0;

export function reloadNow() {
  if (target) sessionStorage.setItem(TRIED, target);
  location.reload();
}

const autoReload = () => !!target && sessionStorage.getItem(TRIED) !== target && !saving() && !editing();

async function check() {
  const current = mine();
  if (!current || document.hidden || Date.now() - lastCheck < GAP) return;
  lastCheck = Date.now();
  const server = await latest();
  if (!server || server === current) return;
  target = server;
  if (autoReload()) return reloadNow();
  ready = true;
  listeners.forEach((l) => l());
}

/** Começa a procurar versões novas; `isSaving`: há alterações a caminho do servidor. */
export function watchForUpdates(isSaving: () => boolean) {
  saving = isSaving;
  if (!mine()) return;
  void check();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void check();
    // a app saiu do ecrã com uma versão nova à espera: recarrega agora, sem ninguém ver
    else if (autoReload()) reloadNow();
  });
  // voltar à página pelo «para trás» do browser (página guardada inteira)
  window.addEventListener("pageshow", (e) => e.persisted && void check());
  setInterval(() => void check(), EVERY);
}

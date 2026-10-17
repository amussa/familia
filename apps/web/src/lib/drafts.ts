import { useEffect, useRef } from "react";

/**
 * Rascunhos guardados neste browser enquanto se escreve: fechar a janela, sair da app ou o
 * telemóvel fechar o separador não faz perder o que já estava escrito.
 */
const PREFIX = "familia:rascunho:";
const MAX_AGE = 60 * 86_400_000;

interface Stored<T> {
  at: number;
  value: T;
}

function parse<T>(raw: string | null): Stored<T> | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    return d && typeof d.at === "number" && Date.now() - d.at < MAX_AGE ? d : null;
  } catch {
    return null;
  }
}

export function readDraft<T>(key: string): T | null {
  try {
    return parse<T>(localStorage.getItem(PREFIX + key))?.value ?? null;
  } catch {
    return null;
  }
}

function writeDraft(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value }));
  } catch {}
}

function clearDraft(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {}
}

// rascunhos esquecidos há mais de 60 dias saem ao abrir a app
try {
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) && !parse(localStorage.getItem(k))) localStorage.removeItem(k);
} catch {}

/**
 * Guarda `value` pouco depois de cada alteração, e logo ao esconder a app ou fechar a janela.
 * Com `empty` o rascunho é apagado (texto vazio, ou já gravado na árvore).
 */
export function useAutosave(key: string, value: unknown, empty: boolean) {
  const latest = useRef({ key, value, empty });
  latest.current = { key, value, empty };

  useEffect(() => {
    const t = setTimeout(() => flush(latest.current), 400);
    return () => clearTimeout(t);
  }, [key, value, empty]);

  useEffect(() => {
    const save = () => flush(latest.current);
    const onHide = () => document.visibilityState === "hidden" && save();
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", onHide);
      save();
    };
  }, []);
}

function flush({ key, value, empty }: { key: string; value: unknown; empty: boolean }) {
  if (empty) clearDraft(key);
  else writeDraft(key, value);
}

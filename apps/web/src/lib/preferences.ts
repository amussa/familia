import type { Preferences } from "@familia/shared";
import { useSyncExternalStore } from "react";
import { api } from "./api";

/**
 * Preferências do utilizador (formato, tema, painel fixado, última família).
 * Ficam na conta, iguais em todos os dispositivos, e com uma cópia neste browser para a app
 * abrir logo como da última vez (o tema é lido antes de tudo, em index.html).
 */
type Key = keyof Preferences;

// chaves e formato no browser (os mesmos de antes, para não perder escolhas já feitas)
const LOCAL: { [K in Key]-?: { key: string; read: (v: string) => Preferences[K] | undefined; write: (v: NonNullable<Preferences[K]>) => string } } = {
  format: { key: "familia:formato", read: (v) => (v === "horizontal" || v === "vertical" ? v : undefined), write: (v) => v },
  theme: { key: "familia:tema", read: (v) => (v === "light" || v === "dark" ? v : undefined), write: (v) => v },
  panelPinned: { key: "familia:painel-fixo", read: (v) => (v === "1" ? true : v === "0" ? false : undefined), write: (v) => (v ? "1" : "0") },
  lastTreeId: { key: "familia:lastTree", read: (v) => v || undefined, write: (v) => v },
  installedOn: {
    key: "familia:instalada-em",
    read: (v) => {
      try {
        const o = JSON.parse(v);
        return o && typeof o === "object" ? o : undefined;
      } catch {
        return undefined;
      }
    },
    write: (v) => JSON.stringify(v),
  },
};
const KEYS = Object.keys(LOCAL) as Key[];
// de quem são as escolhas guardadas neste browser
const OWNER = "familia:prefs-user";

function readLocal() {
  const out: Preferences = {};
  for (const k of KEYS)
    try {
      const v = localStorage.getItem(LOCAL[k].key);
      const parsed = v === null ? undefined : LOCAL[k].read(v);
      if (parsed !== undefined) Object.assign(out, { [k]: parsed });
    } catch {}
  return out;
}

function writeLocal<K extends Key>(k: K, v: Preferences[K]) {
  try {
    if (v === undefined || v === null) localStorage.removeItem(LOCAL[k].key);
    else localStorage.setItem(LOCAL[k].key, (LOCAL[k].write as (x: typeof v) => string)(v));
  } catch {}
}

let prefs = readLocal();
let userId: string | null = null;
// mudadas durante a sincronização: a escolha feita agora ganha à que vem do servidor
let touched = new Set<Key>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function getPreference<K extends Key>(k: K): Preferences[K] {
  return prefs[k];
}

export function setPreference<K extends Key>(k: K, v: Preferences[K]) {
  if (prefs[k] === v) return;
  prefs = { ...prefs, [k]: v };
  touched.add(k);
  writeLocal(k, v);
  notify();
  if (userId) api.updatePreferences({ [k]: v }).catch(() => {});
}

export function subscribePreferences(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function usePreference<K extends Key>(k: K): Preferences[K] {
  return useSyncExternalStore(subscribePreferences, () => prefs[k]);
}

/**
 * Ao entrar: o que está na conta manda. O que só existe neste browser (escolhas feitas antes de
 * as preferências irem para a conta) sobe para a conta, se for deste mesmo utilizador.
 */
export async function syncPreferences(id: string | null) {
  userId = id;
  if (!id) return;
  touched = new Set();
  let owner: string | null = null;
  try {
    owner = localStorage.getItem(OWNER);
    localStorage.setItem(OWNER, id);
  } catch {}
  const server = await api.preferences().catch(() => null);
  if (!server || userId !== id) return;
  const missing: Preferences = {};
  for (const k of KEYS) {
    if (touched.has(k)) continue;
    if (server[k] !== undefined) {
      prefs = { ...prefs, [k]: server[k] };
      writeLocal(k, server[k]);
    } else if (prefs[k] !== undefined && (!owner || owner === id)) Object.assign(missing, { [k]: prefs[k] });
  }
  notify();
  if (Object.keys(missing).length) await api.updatePreferences(missing).catch(() => {});
}

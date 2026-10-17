import { useSyncExternalStore } from "react";
import { api } from "./api";
import { getPreference, setPreference, usePreference } from "./preferences";

/** App instalada e aberta como app (ecrã principal, janela própria), não num separador do browser. */
export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** iPhone/iPad: instala-se à mão (Partilhar → Adicionar ao ecrã principal) e só assim recebe notificações. */
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// estado partilhado (menu da conta e cartões): muda → avisa quem o está a mostrar
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// ---------- instalar ----------

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let installPrompt: InstallPrompt | null = null;
let justInstalled = false;
// o Chrome sabe se a app (WebAPK) está instalada; os outros browsers não (o Brave cria só um atalho)
let chromeSaysInstalled = false;
// um browser que instala a app a sério (Chrome, Edge, Samsung…) só oferece a instalação quando ela
// não está instalada: aí a memória de uma instalação (entretanto apagada) não conta
let offerMeansNotInstalled = false;

export type Platform = "ios" | "android" | "desktop";
export const platform = (): Platform => (isIOS() ? "ios" : /android/i.test(navigator.userAgent) ? "android" : "desktop");

/**
 * Android num browser que só instala atalhos (Brave, Mi Browser, Firefox…): no Chrome a app fica completa,
 * e os links da família abrem logo nela. O Samsung Internet também instala a app a sério.
 */
export const isAndroidNotChrome = () =>
  platform() === "android" &&
  ("brave" in navigator || /MiuiBrowser|XiaoMi|Firefox|OPR|EdgA|YaBrowser|UCBrowser|HeyTap|VivoBrowser/i.test(navigator.userAgent));

/** Abre esta página no Chrome (Android); sem Chrome, fica onde está. */
export const chromeUrl = () =>
  `intent://${location.host}${location.pathname}#Intent;scheme=${location.protocol.slice(0, -1)};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(location.href)};end`;

// a app foi instalada ou aberta como app neste browser há pouco: lembra-se (os separadores do Brave
// partilham os dados com a app que ele instala, mas ele próprio não sabe que está instalada)
const LOCAL_INSTALLED = "familia:app-instalada";
const RECENT_MS = 30 * 86_400_000;
const recent = (iso: string | null | undefined) => !!iso && Date.now() - Date.parse(iso) < RECENT_MS;
function rememberHere() {
  try {
    localStorage.setItem(LOCAL_INSTALLED, new Date().toISOString());
  } catch {}
}
function forgetHere() {
  try {
    localStorage.removeItem(LOCAL_INSTALLED);
  } catch {}
}
function installedHereRecently() {
  try {
    return recent(localStorage.getItem(LOCAL_INSTALLED));
  } catch {
    return false;
  }
}
if (isStandalone()) rememberHere();

// o Chrome oferece a instalação uma vez, cedo: guarda-a para o botão "Instalar"
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e as InstallPrompt;
  // o Brave e afins oferecem sempre (até com o atalho instalado): só nos outros a oferta diz alguma coisa
  if (!isAndroidNotChrome()) {
    offerMeansNotInstalled = true;
    forgetHere();
  }
  emit();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  justInstalled = true;
  rememberHere();
  emit();
});
(navigator as Navigator & { getInstalledRelatedApps?: () => Promise<unknown[]> })
  .getInstalledRelatedApps?.()
  .then((apps) => {
    chromeSaysInstalled = apps.length > 0;
    if (chromeSaysInstalled) emit();
  })
  .catch(() => {});

/**
 * Na app instalada: regista na conta que está instalada neste tipo de aparelho (no máximo uma vez por
 * dia), para o browser desse aparelho deixar de sugerir a instalação.
 */
export function rememberInstall() {
  if (!isStandalone()) return;
  const all = getPreference("installedOn") ?? {};
  const p = platform();
  if (Date.now() - Date.parse(all[p] ?? "") < 86_400_000) return;
  setPreference("installedOn", { ...all, [p]: new Date().toISOString() });
}

export function useInstall() {
  const prompt = useSyncExternalStore(subscribe, () => installPrompt);
  const standalone = isStandalone();
  // instalada e a ser usada como app (aqui, ou o browser confirma)
  const installed = useSyncExternalStore(subscribe, () => justInstalled || standalone || chromeSaysInstalled);
  const account = usePreference("installedOn");
  // provavelmente instalada neste aparelho: no browser sugere-se abrir a app, não instalar outra vez
  const likelyInstalled = installed || (!offerMeansNotInstalled && (installedHereRecently() || recent(account?.[platform()])));
  const ios = isIOS();
  return {
    standalone,
    likelyInstalled,
    ios,
    /** sugerir instalar: há forma de o fazer e a app não parece instalada */
    available: !likelyInstalled && (!!prompt || ios),
    /** o browser deixa instalar (ou reinstalar) daqui: botão do browser, ou instruções no iPhone */
    canInstall: !standalone && !justInstalled && (!!prompt || ios),
    /** o browser oferece a instalação com um botão (não no iPhone) */
    canPrompt: !!prompt,
    /** abre a instalação do browser; false se não houver (no iPhone mostram-se instruções) */
    install: async () => {
      if (!installPrompt) return false;
      const p = installPrompt;
      installPrompt = null;
      emit();
      await p.prompt();
      return (await p.userChoice).outcome === "accepted";
    },
  };
}

// ---------- notificações ----------

/**
 * on/off: ligadas ou não neste dispositivo; denied: bloqueadas nas definições do browser;
 * needs-install: iPhone no Safari (só a app instalada as recebe); unsupported: browser sem notificações
 * ou servidor sem chaves.
 */
export type PushState = "on" | "off" | "denied" | "needs-install" | "unsupported";
let pushState: PushState | null = null;
let serverKey: string | null | undefined;
// a última tentativa de ativar falhou (o browser não conseguiu subscrever)
let pushFailed = false;

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function subscription() {
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function setPushState(s: PushState) {
  pushState = s;
  emit();
  return s;
}

/** Lê o estado deste dispositivo e volta a ligar a subscrição à conta com sessão iniciada. */
export async function refreshPush() {
  if (serverKey === undefined) serverKey = (await api.pushKey().catch(() => ({ publicKey: null }))).publicKey;
  if (!serverKey) return setPushState("unsupported");
  if (!supported()) return setPushState(isIOS() && !isStandalone() ? "needs-install" : "unsupported");
  if (Notification.permission === "denied") return setPushState("denied");
  const sub = Notification.permission === "granted" ? await subscription() : null;
  // outra conta pode ter usado este telemóvel: a subscrição passa a ser de quem está agora
  if (sub) await api.pushSubscribe(sub.toJSON()).catch(() => {});
  return setPushState(sub ? "on" : "off");
}

/** Pede autorização (tem de ser num toque da pessoa) e subscreve este dispositivo. */
export async function enablePush() {
  if (!serverKey || !supported()) return refreshPush();
  pushFailed = false;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return setPushState(permission === "denied" ? "denied" : "off");
    const reg = await navigator.serviceWorker.ready;
    const key = base64UrlToBytes(serverKey);
    let sub = await reg.pushManager.getSubscription();
    // subscrita com outra chave (o servidor mudou de chaves): refaz
    if (sub && !sameKey(sub.options.applicationServerKey, key)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await api.pushSubscribe(sub.toJSON());
    return setPushState("on");
  } catch (e) {
    console.error("Notificações:", e);
    pushFailed = true;
    return setPushState(Notification.permission === "denied" ? "denied" : "off");
  }
}

/** A última tentativa de ativar as notificações falhou. */
export const usePushFailed = () => useSyncExternalStore(subscribe, () => pushFailed);

/** Deixa de receber neste dispositivo (também ao sair da conta). */
export async function disablePush() {
  const sub = supported() ? await subscription() : null;
  if (sub) {
    await api.pushUnsubscribe(sub.endpoint).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  return setPushState(pushState === "on" ? "off" : (pushState ?? "off"));
}

/** Pede ao servidor uma notificação de teste para este dispositivo; true se foi enviada. */
export async function sendTestPush() {
  const sub = supported() ? await subscription() : null;
  return !!sub && (await api.pushTest(sub.endpoint).catch(() => ({ ok: false }))).ok;
}

export function usePush() {
  return useSyncExternalStore(subscribe, () => pushState);
}

function base64UrlToBytes(s: string) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array) {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

/** Regista o service worker (notificações). */
export function registerServiceWorker() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

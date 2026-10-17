import { Bell, Share, SquarePlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { chromeUrl, enablePush, isAndroidNotChrome, useInstall, usePush, usePushFailed } from "../lib/pwa";
import { Button, Logo, Modal } from "./ui";

// "Agora não": a sugestão volta passados 30 dias (escolha deste dispositivo)
const DISMISSED = {
  install: "familia:instalar-dispensado",
  "open-app": "familia:abrir-app-dispensado",
  notifications: "familia:notificacoes-dispensado",
} as const;
type Tip = keyof typeof DISMISSED;

function dismissedRecently(tip: Tip) {
  try {
    const at = Number(localStorage.getItem(DISMISSED[tip]));
    return !!at && Date.now() - at < 30 * 86_400_000;
  } catch {
    return false;
  }
}

/** A sugestão a mostrar por baixo da árvore: instalar a app (telemóvel) ou ativar as notificações. */
export function useAppTip(isMobile: boolean) {
  const install = useInstall();
  const push = usePush();
  const [dismissed, setDismissed] = useState(() => ({
    install: dismissedRecently("install"),
    "open-app": dismissedRecently("open-app"),
    notifications: dismissedRecently("notifications"),
  }));
  // no browser com a app já instalada: lembrar que se abre pelo ícone (um site não abre a app sozinho)
  const tip: Tip | null =
    isMobile && !install.standalone && install.likelyInstalled && !dismissed["open-app"]
      ? "open-app"
      : isMobile && install.available && !dismissed.install
        ? "install"
        : push === "off" && !dismissed.notifications
          ? "notifications"
          : null;
  const dismiss = () => {
    if (!tip) return;
    try {
      localStorage.setItem(DISMISSED[tip], String(Date.now()));
    } catch {}
    setDismissed((d) => ({ ...d, [tip]: true }));
  };
  return { tip, dismiss };
}

export function AppTip({ tip, onDismiss }: { tip: Tip; onDismiss: () => void }) {
  const install = useInstall();
  const pushFailed = usePushFailed();
  return (
    <div className="absolute bottom-[max(16px,env(safe-area-inset-bottom))] inset-x-3 z-10 flex justify-center pointer-events-none">
      <div className="pointer-events-auto w-full max-w-md flex gap-3 rounded-2xl bg-card border border-line shadow-lg p-3">
        {tip === "open-app" ? (
          <>
            <Logo className="w-11 h-11 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold text-sm">Use a app Família</p>
              <p className="text-sm text-muted">
                Abra-a pelo ícone <b className="text-ink">Família</b> no ecrã principal: abre num toque e recebe as notificações.
              </p>
              {/* a memória pode estar errada (o Brave não avisa quando se apaga o atalho) */}
              {install.canPrompt && (
                <p className="text-xs text-muted">
                  Já não a tem no telemóvel?{" "}
                  <button onClick={() => install.install()} className="text-brand font-medium underline underline-offset-2 cursor-pointer">
                    Instalar outra vez
                  </button>
                </p>
              )}
              <Button variant="secondary" className="h-9 sm:h-9" onClick={onDismiss}>
                Percebi
              </Button>
            </div>
          </>
        ) : tip === "install" ? (
          <>
            <Logo className="w-11 h-11 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold text-sm">Instale a app Família</p>
              {install.ios ? (
                <>
                  <p className="text-sm text-muted">
                    No Safari, toque em <Share size={15} className="inline -mt-1 text-ink" /> <b className="text-ink">Partilhar</b> e depois em{" "}
                    <b className="text-ink">Adicionar ao ecrã principal</b>. Assim também recebe as notificações da família.
                  </p>
                  <Button variant="secondary" className="h-9 sm:h-9" onClick={onDismiss}>
                    Percebi
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted">Fica no ecrã principal do telemóvel e abre-se num toque, como as outras apps.</p>
                  {isAndroidNotChrome() && (
                    <p className="text-xs text-muted">
                      Neste browser fica um atalho. No{" "}
                      <a href={chromeUrl()} className="text-brand font-medium underline underline-offset-2">
                        Chrome
                      </a>{" "}
                      a app fica completa e os links da família abrem logo nela.
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Button className="h-9 sm:h-9" onClick={() => install.install()}>
                      Instalar
                    </Button>
                    <Button variant="ghost" className="h-9 sm:h-9 text-muted" onClick={onDismiss}>
                      Agora não
                    </Button>
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <span className="w-11 h-11 shrink-0 grid place-items-center rounded-xl bg-brand-soft text-brand">
              <Bell size={20} />
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold text-sm">Receber notificações?</p>
              <p className="text-sm text-muted">Saiba quando alguém da família acrescenta ou corrige pessoas na árvore.</p>
              {pushFailed && <p className="text-xs text-danger">Não foi possível ativar neste browser. Tente outra vez, ou use o Chrome.</p>}
              <div className="flex gap-2">
                <Button className="h-9 sm:h-9" onClick={() => enablePush()}>
                  Ativar
                </Button>
                <Button variant="ghost" className="h-9 sm:h-9 text-muted" onClick={onDismiss}>
                  Agora não
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Como instalar no iPhone (o Safari não tem botão de instalar). */
export function InstallHelp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Instalar a app no iPhone" onClose={onClose}>
      <ol className="space-y-4">
        <Step n={1}>
          Abra esta página no <b>Safari</b>. Se abriu o link no WhatsApp, use primeiro «Abrir no Safari».
        </Step>
        <Step n={2}>
          Toque em <Share size={16} className="inline -mt-1" /> <b>Partilhar</b>, na barra do Safari.
        </Step>
        <Step n={3}>
          Escolha <SquarePlus size={16} className="inline -mt-1" /> <b>Adicionar ao ecrã principal</b> e toque em <b>Adicionar</b>.
        </Step>
        <Step n={4}>
          Abra a app <b>Família</b> no ecrã principal. As notificações ativam-se no menu da sua conta, dentro da app.
        </Step>
      </ol>
      <Button className="w-full mt-6" onClick={onClose}>
        Percebi
      </Button>
    </Modal>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3 text-sm">
      <span className="w-7 h-7 shrink-0 grid place-items-center rounded-full bg-brand-soft text-brand font-semibold">{n}</span>
      <span className="pt-1">{children}</span>
    </li>
  );
}

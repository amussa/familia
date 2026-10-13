import { useSyncExternalStore } from "react";

const query = "(max-width: 767px)";

function subscribe(cb: () => void) {
  const mq = window.matchMedia(query);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

/** Ecrã de telemóvel: a interface troca os botões à volta do cartão por uma barra de ações. */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

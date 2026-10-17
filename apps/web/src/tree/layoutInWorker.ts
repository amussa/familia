import type { Person, Union } from "@familia/shared";
import { layoutTree, type LayoutMode, type LayoutResult } from "./layout";

export interface LayoutRequest {
  persons: Person[];
  unions: Union[];
  mode: LayoutMode;
}

/**
 * Desenho da árvore calculado num worker: numa árvore grande demora segundos e, na página, deixava-a
 * parada. Cada pedido tem o seu worker, terminado no fim ou quando o pedido é cancelado (`signal`),
 * para um desenho que já não interessa não atrasar o seguinte. Se o browser não correr o worker,
 * calcula na página, como antes.
 */
export function layoutInWorker(req: LayoutRequest, signal: AbortSignal): Promise<LayoutResult> {
  if (signal.aborted) return Promise.reject(signal.reason);
  const inPage = () => layoutTree(req.persons, req.unions, req.mode);
  let worker: Worker;
  try {
    worker = new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return inPage();
  }
  return new Promise((resolve, reject) => {
    const finish = () => {
      worker.terminate();
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      finish();
      reject(signal.reason);
    };
    worker.onmessage = (e: MessageEvent<LayoutResult>) => {
      finish();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      finish();
      inPage().then(resolve, reject);
    };
    signal.addEventListener("abort", onAbort);
    worker.postMessage(req);
  });
}

import { layoutTree } from "./layout";
import type { LayoutRequest } from "./layoutInWorker";

/** Calcula o desenho da árvore fora da página (ver layoutInWorker). */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<LayoutRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};
scope.onmessage = async ({ data }) => scope.postMessage(await layoutTree(data.persons, data.unions, data.mode));

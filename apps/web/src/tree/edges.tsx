import { BaseEdge, type Edge, type EdgeProps } from "@xyflow/react";
import { memo } from "react";
import { PERSON_H, PERSON_W, UNION_SIZE } from "./layout";

export type FamilyEdgeData = {
  /** altura da linha horizontal deste casal (faixa própria) */
  busY?: number;
  /** pertence à pessoa selecionada (ou ao caminho dos Laços): desenhada a verde */
  highlight?: boolean;
  /** fora do caminho dos Laços: esbatida */
  dim?: boolean;
  /** filho em coluna: x da linha vertical por onde a ligação desce até entrar pela esquerda */
  stackX?: number;
};
type FamilyEdge = Edge<FamilyEdgeData>;

const R = 8;
/** largura invisível onde a linha apanha o toque (escolher a relação) */
const HIT = 24;

/** Caminho ortogonal com cantos arredondados pelos pontos dados. */
function rounded(points: [number, number][]) {
  const pts = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    const r = Math.min(R, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2);
    const ax = x - Math.sign(x - px) * r;
    const ay = y - Math.sign(y - py) * r;
    const bx = x + Math.sign(nx - x) * r;
    const by = y + Math.sign(ny - y) * r;
    d += ` L ${ax} ${ay} Q ${x} ${y} ${bx} ${by}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L ${last[0]} ${last[1]}`;
}

const style = (data?: FamilyEdgeData) =>
  data?.highlight ? { stroke: "var(--color-brand)", strokeWidth: 2.6 } : data?.dim ? { opacity: 0.25 } : undefined;

/** Cônjuge → ponto da união: desce a direito e segue na horizontal até ao ponto. */
export const PartnerEdge = memo(function PartnerEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<FamilyEdge>) {
  const y = targetY + UNION_SIZE / 2;
  return <BaseEdge id={id} interactionWidth={HIT} path={rounded([[sourceX, sourceY], [sourceX, y], [targetX, y]])} style={style(data)} />;
});

/** Ponto da união → filho: desce até à faixa do casal, segue na horizontal e desce até ao filho. */
export const ChildEdge = memo(function ChildEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<FamilyEdge>) {
  const bus = data?.busY ?? targetY - 16;
  if (data?.stackX !== undefined) {
    // em coluna: desce pela linha vertical e entra no cartão pela esquerda
    const midY = targetY + PERSON_H / 2;
    const left = targetX - PERSON_W / 2;
    return (
      <BaseEdge
        id={id}
        interactionWidth={HIT}
        path={rounded([[sourceX, sourceY], [sourceX, bus], [data.stackX, bus], [data.stackX, midY], [left, midY]])}
        style={style(data)}
      />
    );
  }
  // filho quase por baixo do ponto: verticais a direito com um pequeno S na faixa do casal
  // (uma curva única de ponta a ponta fica uma diagonal comprida quando as gerações estão afastadas)
  if (Math.abs(targetX - sourceX) < 2 * R) {
    const h = Math.min(R, (bus - sourceY) / 2, (targetY - bus) / 2);
    const path =
      `M ${sourceX} ${sourceY} L ${sourceX} ${bus - h}` +
      ` C ${sourceX} ${bus}, ${targetX} ${bus}, ${targetX} ${bus + h} L ${targetX} ${targetY}`;
    return <BaseEdge id={id} interactionWidth={HIT} path={path} style={style(data)} />;
  }
  return (
    <BaseEdge
      id={id}
      interactionWidth={HIT}
      path={rounded([[sourceX, sourceY], [sourceX, bus], [targetX, bus], [targetX, targetY]])}
      style={style(data)}
    />
  );
});

/**
 * Cônjuge → ponto do casamento do lado direito (pessoa com vários cônjuges, formato vertical):
 * sai do meio do lado direito do cartão e forma um colchete com o outro cônjuge até ao ponto.
 */
export const PartnerSideEdge = memo(function PartnerSideEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<FamilyEdge>) {
  const right = sourceX + PERSON_W / 2;
  const mid = sourceY - PERSON_H / 2;
  const dotY = targetY + UNION_SIZE / 2;
  return <BaseEdge id={id} interactionWidth={HIT} path={rounded([[right, mid], [targetX, mid], [targetX, dotY]])} style={style(data)} />;
});

export const edgeTypes = { partner: PartnerEdge, partnerSide: PartnerSideEdge, child: ChildEdge };

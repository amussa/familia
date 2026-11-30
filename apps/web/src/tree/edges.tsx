import type { Node, NodeProps } from "@xyflow/react";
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

type Point = { x: number; y: number };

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

/**
 * Onde uma linha toca num cartão ou no ponto do casal: o meio do lado de cima ou de baixo, 3 px fora do
 * cartão e 2 px fora do ponto (os sítios onde o React Flow as ligava, pelos pontos de ligação dos nós).
 */
export function anchor(node: { type?: string; position: Point }, side: "top" | "bottom"): Point {
  const { x, y } = node.position;
  if (node.type === "union") return { x: x + UNION_SIZE / 2, y: side === "top" ? y - 2 : y + UNION_SIZE + 2 };
  return { x: x + PERSON_W / 2, y: side === "top" ? y - 3 : y + PERSON_H + 3 };
}

/**
 * Caminho de uma linha da árvore, do ponto de baixo da origem (`s`) ao ponto de cima do destino (`t`):
 * - "partner": cônjuge → ponto da união: desce a direito e segue na horizontal até ao ponto;
 * - "partnerSide": cônjuge → ponto do casamento do lado direito (pessoa com vários cônjuges, formato
 *   vertical): sai do meio do lado direito do cartão e forma um colchete com o outro cônjuge até ao ponto;
 * - "child": ponto da união → filho: desce até à faixa do casal, segue na horizontal e desce até ao filho.
 */
export function edgePath(type: string | undefined, s: Point, t: Point, data?: FamilyEdgeData) {
  if (type === "partner") {
    const y = t.y + UNION_SIZE / 2;
    return rounded([[s.x, s.y], [s.x, y], [t.x, y]]);
  }
  if (type === "partnerSide") {
    const right = s.x + PERSON_W / 2;
    const mid = s.y - PERSON_H / 2;
    return rounded([[right, mid], [t.x, mid], [t.x, t.y + UNION_SIZE / 2]]);
  }
  const bus = data?.busY ?? t.y - 16;
  if (data?.stackX !== undefined) {
    // em coluna: desce pela linha vertical e entra no cartão pela esquerda
    const midY = t.y + PERSON_H / 2;
    const left = t.x - PERSON_W / 2;
    return rounded([[s.x, s.y], [s.x, bus], [data.stackX, bus], [data.stackX, midY], [left, midY]]);
  }
  // filho quase por baixo do ponto: verticais a direito com um pequeno S na faixa do casal
  // (uma curva única de ponta a ponta fica uma diagonal comprida quando as gerações estão afastadas)
  if (Math.abs(t.x - s.x) < 2 * R) {
    const h = Math.min(R, (bus - s.y) / 2, (t.y - bus) / 2);
    return `M ${s.x} ${s.y} L ${s.x} ${bus - h}` + ` C ${s.x} ${bus}, ${t.x} ${bus}, ${t.x} ${bus + h} L ${t.x} ${t.y}`;
  }
  return rounded([[s.x, s.y], [s.x, bus], [t.x, bus], [t.x, t.y]]);
}

/** Retângulo que contém o caminho (todos os números de um caminho são pares x y). */
export function pathBounds(d: string) {
  const n = d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)!.map(Number);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i + 1 < n.length; i += 2) {
    minX = Math.min(minX, n[i]);
    maxX = Math.max(maxX, n[i]);
    minY = Math.min(minY, n[i + 1]);
    maxY = Math.max(maxY, n[i + 1]);
  }
  return { minX, minY, maxX, maxY };
}

export interface Line {
  id: string;
  d: string;
  highlight?: boolean;
  dim?: boolean;
}
export type LinesNodeType = Node<{ lines: Line[]; ox: number; oy: number; w: number; h: number }, "lines">;

const highlightStyle = { stroke: "var(--color-brand)", strokeWidth: 2.6 };
const dimStyle = { opacity: 0.25 };

/**
 * As linhas da árvore todas num só desenho (um <svg> num nó do tamanho da árvore), em vez de uma ligação
 * do React Flow por linha: no iPhone, centenas de <svg> separados a entrar e a sair da página a cada
 * movimento do dedo tornavam o arrasto lento. Cada linha mantém as classes das ligações do React Flow
 * (cor, hover, faixa invisível do toque); o toque numa linha chega ao TreeEditor pelo clique neste nó.
 */
export const LinesNode = memo(function LinesNode({ data }: NodeProps<LinesNodeType>) {
  return (
    <svg width={data.w} height={data.h} style={{ display: "block", overflow: "visible", pointerEvents: "none" }}>
      <g transform={`translate(${-data.ox} ${-data.oy})`}>
        {data.lines.map((l) => (
          <g key={l.id} className="react-flow__edge" data-edge-id={l.id}>
            <path d={l.d} fill="none" className="react-flow__edge-path" style={l.highlight ? highlightStyle : l.dim ? dimStyle : undefined} />
            <path d={l.d} fill="none" strokeOpacity={0} strokeWidth={HIT} className="react-flow__edge-interaction" />
          </g>
        ))}
      </g>
    </svg>
  );
});

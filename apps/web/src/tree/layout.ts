import type { Person, Union } from "@familia/shared";
import type { ELK as ElkInstance, ElkNode } from "elkjs/lib/elk-api";

export const PERSON_W = 216;
export const PERSON_H = 76;
export const UNION_SIZE = 10;

export interface LayoutResult {
  persons: Map<string, { x: number; y: number }>;
  unions: Map<string, { x: number; y: number }>;
  /** altura da linha horizontal que liga cada casal aos filhos */
  busY: Map<string, number>;
}

// o ELK é grande: só é carregado quando a árvore é desenhada
let elk: Promise<ElkInstance> | undefined;
const getElk = () => (elk ??= import("elkjs/lib/elk.bundled.js").then((m) => new m.default()));

/**
 * Atribui uma geração a cada pessoa: cônjuges na mesma geração, filhos abaixo dos pais.
 * Só aumenta valores, por isso termina; o limite protege contra dados inconsistentes.
 */
export function generations(persons: Person[], unions: Union[]) {
  const gen = new Map(persons.map((p) => [p.id, 0]));
  const get = (id: string | null) => (id ? (gen.get(id) ?? 0) : 0);
  const partnersOf = (u: Union) => [u.partnerA, u.partnerB].filter((p): p is string => !!p);

  for (let iter = 0, changed = true; changed && iter < persons.length * 4 + 10; iter++) {
    changed = false;
    const raise = (id: string, v: number) => {
      if (get(id) < v) {
        gen.set(id, v);
        changed = true;
      }
    };
    for (const u of unions) {
      const ps = partnersOf(u);
      if (ps.length) {
        // cônjuges alinhados e filhos uma geração abaixo
        const pg = Math.max(...ps.map(get));
        ps.forEach((p) => raise(p, pg));
        u.children.forEach((c) => raise(c, pg + 1));
        // pais "descem" até ficarem logo acima do filho mais alto
        if (u.children.length) {
          const cg = Math.min(...u.children.map(get));
          ps.forEach((p) => raise(p, cg - 1));
        }
      } else if (u.children.length) {
        // irmãos sem pais conhecidos ficam alinhados
        const cg = Math.max(...u.children.map(get));
        u.children.forEach((c) => raise(c, cg));
      }
    }
  }
  return gen;
}

export function unionGeneration(u: Union, gen: Map<string, number>) {
  const ps = [u.partnerA, u.partnerB].filter((p): p is string => !!p);
  if (ps.length) return Math.max(...ps.map((p) => gen.get(p) ?? 0));
  return Math.min(...u.children.map((c) => gen.get(c) ?? 0)) - 1;
}

/**
 * Usa o ELK "layered" com partições: geração g → partição 2g (pessoas),
 * uniões dessa geração → 2g+1. Assim cada geração fica numa linha e o ponto
 * da união fica entre o casal e os filhos.
 */
export async function layoutTree(persons: Person[], unions: Union[]): Promise<LayoutResult> {
  const gen = generations(persons, unions);
  const uGen = new Map(unions.map((u) => [u.id, unionGeneration(u, gen)]));
  const minGen = Math.min(0, ...gen.values(), ...[...uGen.values()].map((g) => g));
  const part = (g: number, isUnion: boolean) => String((g - minGen) * 2 + (isUnion ? 1 : 0) + 2);

  // ordem estável: pessoas pela ordem de criação ajuda o ELK a manter a árvore previsível
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.partitioning.activate": "true",
      "elk.layered.spacing.nodeNodeBetweenLayers": "44",
      "elk.spacing.nodeNode": "28",
      "elk.layered.spacing.edgeNodeBetweenLayers": "14",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.crossingMinimization.forceNodeModelOrder": "false",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.separateConnectedComponents": "true",
      "elk.spacing.componentComponent": "80",
    },
    children: [
      ...persons.map((p) => ({
        id: p.id,
        width: PERSON_W,
        height: PERSON_H,
        layoutOptions: { "elk.partitioning.partition": part(gen.get(p.id) ?? 0, false) },
      })),
      ...unions.map((u) => ({
        id: u.id,
        width: UNION_SIZE,
        height: UNION_SIZE,
        layoutOptions: { "elk.partitioning.partition": part(uGen.get(u.id)!, true) },
      })),
    ],
    edges: unions.flatMap((u) => [
      ...[u.partnerA, u.partnerB]
        .filter((p): p is string => !!p)
        .map((p) => ({ id: `${p}>${u.id}`, sources: [p], targets: [u.id] })),
      ...u.children.map((c) => ({ id: `${u.id}>${c}`, sources: [u.id], targets: [c] })),
    ]),
  };

  const res = await (await getElk()).layout(graph);
  const out: LayoutResult = { persons: new Map(), unions: new Map(), busY: new Map() };
  const unionIds = new Set(unions.map((u) => u.id));
  for (const n of res.children ?? []) {
    (unionIds.has(n.id) ? out.unions : out.persons).set(n.id, { x: n.x ?? 0, y: n.y ?? 0 });
  }
  // o ponto da união fica no meio do casal
  for (const u of unions) {
    const centers = [u.partnerA, u.partnerB]
      .map((p) => (p ? out.persons.get(p) : undefined))
      .filter((p): p is { x: number; y: number } => !!p)
      .map((p) => p.x + PERSON_W / 2);
    const pos = out.unions.get(u.id);
    if (pos && centers.length) pos.x = centers.reduce((a, b) => a + b, 0) / centers.length - UNION_SIZE / 2;
  }
  assignBusLanes(unions, out);
  return out;
}

/**
 * Cada casal tem a sua linha horizontal até aos filhos. Quando as linhas de casais diferentes
 * da mesma geração se sobrepõem, ficam a alturas diferentes ("faixas") para não se confundirem.
 */
function assignBusLanes(unions: Union[], out: LayoutResult) {
  type Bus = { id: string; from: number; to: number; top: number; bottom: number; lane: number };
  const rows = new Map<number, Bus[]>();
  for (const u of unions) {
    const pos = out.unions.get(u.id);
    const kids = u.children.map((c) => out.persons.get(c)).filter((p): p is { x: number; y: number } => !!p);
    if (!pos || !kids.length) continue;
    const ux = pos.x + UNION_SIZE / 2;
    const xs = [ux, ...kids.map((k) => k.x + PERSON_W / 2)];
    const childTop = Math.min(...kids.map((k) => k.y));
    const bus = { id: u.id, from: Math.min(...xs), to: Math.max(...xs), top: pos.y + UNION_SIZE + 6, bottom: childTop - 10, lane: 0 };
    const key = Math.round(childTop);
    rows.set(key, [...(rows.get(key) ?? []), bus]);
  }
  for (const buses of rows.values()) {
    // atribuição gulosa de faixas: cada linha fica na primeira faixa livre
    const laneEnds: number[] = [];
    for (const b of [...buses].sort((a, c) => a.from - c.from)) {
      let lane = laneEnds.findIndex((end) => end < b.from - 14);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = b.to;
      b.lane = lane;
    }
    const lanes = Math.max(1, laneEnds.length);
    for (const b of buses) out.busY.set(b.id, b.top + ((b.bottom - b.top) * (b.lane + 1)) / (lanes + 1));
  }
}

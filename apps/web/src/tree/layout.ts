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
 * Geração relativa de cada pessoa, percorrendo a família em todas as direções a partir de alguém:
 * cônjuge e irmão = mesma geração, pai/mãe = uma acima, filho = uma abaixo. Assim dois ramos
 * ligados por um casamento ficam alinhados entre si (os irmãos de cada cônjuge na mesma linha).
 */
function relativeGenerations(persons: Person[], unions: Union[]) {
  const links = new Map<string, { to: string; d: number }[]>(persons.map((p) => [p.id, []]));
  const link = (a: string, b: string, d: number) => {
    links.get(a)?.push({ to: b, d });
    links.get(b)?.push({ to: a, d: -d });
  };
  for (const u of unions) {
    const ps = [u.partnerA, u.partnerB].filter((p): p is string => !!p);
    if (ps.length === 2) link(ps[0], ps[1], 0);
    for (const c of u.children) ps.forEach((p) => link(p, c, 1));
    // irmãos (também sem pais conhecidos) na mesma geração
    for (let i = 1; i < u.children.length; i++) link(u.children[0], u.children[i], 0);
  }
  const gen = new Map<string, number>();
  for (const start of persons) {
    if (gen.has(start.id)) continue;
    gen.set(start.id, 0);
    const queue = [start.id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const { to, d } of links.get(cur) ?? []) {
        if (gen.has(to)) continue; // casamentos entre gerações: o primeiro caminho decide, o ajuste abaixo corrige
        gen.set(to, gen.get(cur)! + d);
        queue.push(to);
      }
    }
  }
  return gen;
}

/**
 * Atribui uma geração a cada pessoa: parte das gerações relativas e só corrige o que for
 * impossível (um filho tem de ficar abaixo dos pais; cônjuges na mesma linha).
 * Só aumenta valores, por isso termina; o limite protege contra dados inconsistentes.
 */
export function generations(persons: Person[], unions: Union[]) {
  const gen = relativeGenerations(persons, unions);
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

/** Espaço entre cônjuges dentro do mesmo bloco de casal. */
const COUPLE_GAP = 28;
/** Distância do fundo do casal ao ponto da união. */
const UNION_DROP = 18;

/**
 * Agrupa cada pessoa com os seus cônjuges num bloco, para nunca ficarem separados.
 * Quem tem vários cônjuges fica ao centro, com eles dos dois lados.
 */
function coupleBlocks(persons: Person[], unions: Union[]) {
  const adj = new Map<string, Set<string>>(persons.map((p) => [p.id, new Set()]));
  for (const u of unions)
    if (u.partnerA && u.partnerB) {
      adj.get(u.partnerA)?.add(u.partnerB);
      adj.get(u.partnerB)?.add(u.partnerA);
    }
  const seen = new Set<string>();
  const blocks: string[][] = [];
  for (const p of persons) {
    if (seen.has(p.id)) continue;
    // componente ligado por casamentos
    const comp: string[] = [];
    const stack = [p.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      comp.push(id);
      adj.get(id)?.forEach((n) => stack.push(n));
    }
    blocks.push(orderBlock(comp, adj));
  }
  return blocks;
}

function orderBlock(comp: string[], adj: Map<string, Set<string>>) {
  if (comp.length <= 2) return comp;
  const deg = (id: string) => adj.get(id)?.size ?? 0;
  // cadeia (A–B–C): percorre a partir de uma ponta
  const ends = comp.filter((id) => deg(id) === 1);
  if (ends.length === 2 && comp.every((id) => deg(id) <= 2)) {
    const order = [ends[0]];
    while (order.length < comp.length) {
      const next = [...adj.get(order[order.length - 1])!].find((n) => !order.includes(n));
      if (!next) break;
      order.push(next);
    }
    return order;
  }
  // caso geral: quem tem mais cônjuges ao centro, os cônjuges repartidos pelos dois lados
  const hub = [...comp].sort((a, b) => deg(b) - deg(a))[0];
  const partners = [...adj.get(hub)!];
  const left = partners.slice(0, Math.floor(partners.length / 2));
  const right = partners.slice(left.length);
  const order = [...left, hub, ...right];
  for (const id of comp) if (!order.includes(id)) order.push(id);
  return order;
}

/**
 * Ordem de cada linha, família a família: começa nos antepassados de topo e desce, e cada pessoa
 * é posta logo a seguir aos irmãos que já estão na linha (irmãos ficam sempre juntos).
 * Depois vira cada casal para que cada cônjuge fique do lado da sua própria família.
 */
function familyOrder(blocks: string[][], unions: Union[], blockGen: (b: string[]) => number) {
  const where = new Map<string, number>();
  blocks.forEach((b, bi) => b.forEach((id) => where.set(id, bi)));
  const parentUnion = new Map<string, Union>();
  for (const u of unions) for (const c of u.children) parentUnion.set(c, u);
  const siblingsOf = (id: string) => (parentUnion.get(id)?.children ?? []).filter((c) => c !== id);
  const ownUnions = (bi: number) => unions.filter((u) => [u.partnerA, u.partnerB].some((p) => p && where.get(p) === bi));

  const rows = new Map<number, number[]>();
  const placed = new Set<number>();
  // blocos vizinhos que pertencem ao mesmo grupo de irmãos de "member"
  const sameFamily = (member: string, bi: number) => blocks[bi].some((id) => id === member || siblingsOf(member).includes(id));
  const place = (bi: number) => {
    const g = blockGen(blocks[bi]);
    const row = rows.get(g) ?? [];
    rows.set(g, row);
    const sibIdx = blocks[bi].flatMap(siblingsOf).map((s) => row.indexOf(where.get(s)!)).filter((i) => i >= 0);
    if (!sibIdx.length) return void row.push(bi);
    const k = Math.max(...sibIdx);
    const anchor = row[k];
    // o irmão já colocado pode estar casado com alguém de outra família, a meio dos irmãos dessa
    // pessoa: o casal passa para a ponta desse grupo, e a nova família fica do lado de fora
    const mySibs = new Set(blocks[bi].flatMap(siblingsOf));
    const spouse = blocks[anchor].find((id) => !mySibs.has(id));
    if (spouse) {
      let lo = k;
      let hi = k;
      while (lo > 0 && sameFamily(spouse, row[lo - 1])) lo--;
      while (hi < row.length - 1 && sameFamily(spouse, row[hi + 1])) hi++;
      row.splice(k, 1);
      row.splice(hi, 0, anchor); // ponta direita do grupo do cônjuge
      return void row.splice(hi + 1, 0, bi);
    }
    row.splice(k + 1, 0, bi);
  };
  const visit = (bi: number) => {
    if (placed.has(bi)) return;
    placed.add(bi);
    place(bi);
    for (const u of ownUnions(bi)) for (const c of u.children) if (where.has(c)) visit(where.get(c)!);
  };
  // começa pelos blocos sem pais na árvore, dos mais antigos para os mais novos
  const roots = blocks
    .map((b, bi) => bi)
    .filter((bi) => blocks[bi].every((id) => !parentUnion.has(id)))
    .sort((a, b) => blockGen(blocks[a]) - blockGen(blocks[b]));
  roots.forEach(visit);
  blocks.forEach((_, bi) => visit(bi));

  // cada cônjuge do lado dos seus irmãos
  for (const row of rows.values())
    row.forEach((bi, pos) => {
      const b = blocks[bi];
      if (b.length !== 2) return;
      const side = (id: string) => {
        const idx = siblingsOf(id).map((s) => row.indexOf(where.get(s)!)).filter((i) => i >= 0 && i !== pos);
        return idx.length ? idx.reduce((a, c) => a + c, 0) / idx.length - pos : 0;
      };
      if (side(b[0]) > side(b[1])) b.reverse();
    });

  return [...rows.entries()].sort((a, b) => a[0] - b[0]).flatMap(([, r]) => r);
}

/**
 * Layout com o ELK "layered": cada bloco de casal é um nó (os cônjuges nunca se separam),
 * cada geração uma linha (partições), e as ligações saem do ponto exato do casal (portas fixas)
 * para o ponto exato de cada filho — assim o ELK mantém os irmãos juntos e cruza menos linhas.
 */
export async function layoutTree(persons: Person[], unions: Union[]): Promise<LayoutResult> {
  const gen = generations(persons, unions);
  const blocks = coupleBlocks(persons, unions);
  const blockGen = (b: string[]) => Math.max(...b.map((id) => gen.get(id) ?? 0));
  // a ordem dentro de cada linha é decidida aqui (família a família) e o ELK respeita-a
  const order = familyOrder(blocks, unions, blockGen);
  const where = new Map<string, { block: number; index: number }>();
  blocks.forEach((b, bi) => b.forEach((id, i) => where.set(id, { block: bi, index: i })));
  const slotX = (i: number) => i * (PERSON_W + COUPLE_GAP);

  // x do ponto de cada união, relativo ao seu bloco
  const unionLocalX = new Map<string, number>();
  for (const u of unions) {
    const ps = [u.partnerA, u.partnerB].filter((p): p is string => !!p && where.has(p));
    if (!ps.length) continue;
    const xs = ps.map((p) => slotX(where.get(p)!.index) + PERSON_W / 2);
    unionLocalX.set(u.id, xs.reduce((a, b) => a + b, 0) / xs.length);
  }
  // irmãos sem pais conhecidos: um pequeno nó invisível no lugar dos pais
  const orphanUnions = unions.filter((u) => !unionLocalX.has(u.id) && u.children.length);

  const gens = [...blocks.map(blockGen), ...orphanUnions.map((u) => unionGeneration(u, gen))];
  const minGen = Math.min(0, ...gens);
  const part = (g: number, half = 0) => String((g - minGen) * 2 + half + 2);

  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.partitioning.activate": "true",
      "elk.layered.spacing.nodeNodeBetweenLayers": "64",
      "elk.spacing.nodeNode": "40",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.layered.crossingMinimization.forceNodeModelOrder": "true",
      "elk.separateConnectedComponents": "true",
      "elk.spacing.componentComponent": "80",
    },
    children: [
      ...order.map((bi) => [blocks[bi], bi] as const).map(([b, bi]) => ({
        id: `b${bi}`,
        width: slotX(b.length - 1) + PERSON_W,
        height: PERSON_H,
        layoutOptions: { "elk.partitioning.partition": part(blockGen(b)), "elk.portConstraints": "FIXED_POS" },
        ports: [
          // entrada de cada pessoa (em cima, ao centro do cartão)
          ...b.map((id, i) => ({
            id: `${id}:in`,
            width: 1,
            height: 1,
            x: slotX(i) + PERSON_W / 2,
            y: 0,
            layoutOptions: { "elk.port.side": "NORTH" },
          })),
          // saída de cada casal (em baixo, no ponto da união)
          ...unions
            .filter((u) => unionLocalX.has(u.id) && where.get((u.partnerA ?? u.partnerB)!)?.block === bi)
            .map((u) => ({
              id: `${u.id}:out`,
              width: 1,
              height: 1,
              x: unionLocalX.get(u.id)!,
              y: PERSON_H,
              layoutOptions: { "elk.port.side": "SOUTH" },
            })),
        ],
      })),
      ...orphanUnions.map((u) => ({
        id: `o${u.id}`,
        width: UNION_SIZE,
        height: UNION_SIZE,
        layoutOptions: { "elk.partitioning.partition": part(unionGeneration(u, gen), 1) },
      })),
    ],
    edges: unions.flatMap((u) =>
      u.children
        .filter((c) => where.has(c))
        .map((c) => ({
          id: `${u.id}>${c}`,
          sources: [unionLocalX.has(u.id) ? `${u.id}:out` : `o${u.id}`],
          targets: [`${c}:in`],
        })),
    ),
  };

  const res = await (await getElk()).layout(graph);
  const out: LayoutResult = { persons: new Map(), unions: new Map(), busY: new Map() };
  const placed = new Map((res.children ?? []).map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]));
  blocks.forEach((b, bi) => {
    const pos = placed.get(`b${bi}`) ?? { x: 0, y: 0 };
    b.forEach((id, i) => out.persons.set(id, { x: pos.x + slotX(i), y: pos.y }));
  });
  for (const u of unions) {
    const lx = unionLocalX.get(u.id);
    const anyPartner = u.partnerA ?? u.partnerB;
    if (lx !== undefined && anyPartner) {
      const bpos = placed.get(`b${where.get(anyPartner)!.block}`) ?? { x: 0, y: 0 };
      out.unions.set(u.id, { x: bpos.x + lx - UNION_SIZE / 2, y: bpos.y + PERSON_H + UNION_DROP });
    } else {
      out.unions.set(u.id, placed.get(`o${u.id}`) ?? { x: 0, y: 0 });
    }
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

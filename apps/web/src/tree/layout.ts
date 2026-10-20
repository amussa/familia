/**
 * Desenho da árvore (posições). As regras e as prioridades estão documentadas em
 * docs/desenho-da-arvore.md — mantenha esse documento atualizado ao mudar este ficheiro.
 */
import type { Gender, Person, Union } from "@familia/shared";
import { generations } from "@familia/shared/generations";



export const PERSON_W = 216;
export const PERSON_H = 76;
export const UNION_SIZE = 10;

export interface LayoutResult {
  persons: Map<string, { x: number; y: number }>;
  unions: Map<string, { x: number; y: number }>;
  /** altura da linha horizontal que liga cada casal aos filhos */
  busY: Map<string, number>;
  /** molduras dos casais desenhados na vertical */
  frames: { id: string; x: number; y: number; w: number; h: number }[];
  /** casais desenhados na vertical (sem linhas cônjuge → ponto: a moldura mostra o casal) */
  verticalUnions: Set<string>;
  /** casamentos com o ponto ao lado direito (pessoa com vários cônjuges, na vertical): ligados por colchete */
  sideUnions: Set<string>;
  /** abaixo desta altura podem passar as linhas horizontais de cada casal (fundo da moldura) */
  unionFloor: Map<string, number>;
  /** pessoas a que a linha chega pela esquerda (em coluna): id → x da linha vertical */
  stacked: Map<string, number>;
  /** pais em falta: cartões "?" (as posições estão em `persons`) */
  missing: MissingParent[];
}

/** Pai ou mãe em falta: desenhado como um cartão "?" no lugar de quem falta. */
export interface MissingParent {
  id: string;
  /** os casais a que falta esta pessoa (quem tem vários filhos sem o outro progenitor: um "?" para todos) */
  unionIds: string[];
  /** pai (male), mãe (female) ou sem saber (unknown: o outro progenitor não tem género indicado) */
  gender: Gender;
  /** um dos filhos: indicar-lhe pai ou mãe preenche este lugar */
  childId: string;
}

/** Os cartões "?" têm ids próprios, que nunca são de uma pessoa. */
export const isMissingId = (id: string) => id.startsWith("?");

/** Formatos de visualização em ensaio. */
export interface LayoutMode {
  /** casais um por cima do outro, numa moldura */
  couplesVertical: boolean;
  /** irmãos sem descendência numa coluna por baixo dos pais */
  leavesVertical: boolean;
}
export const DEFAULT_MODE: LayoutMode = { couplesVertical: false, leavesVertical: false };
/** Espaço entre cônjuges empilhados. */
const COUPLE_VGAP = 10;
/** Espaço entre irmãos empilhados. */
const STACK_GAP = 14;
/** Recuo da coluna de irmãos (a linha vertical passa no recuo). */
const STACK_INDENT = 32;


export function unionGeneration(u: Union, gen: Map<string, number>) {
  const ps = [u.partnerA, u.partnerB].filter((p): p is string => !!p);
  if (ps.length) return Math.max(...ps.map((p) => gen.get(p) ?? 0));
  return Math.min(...u.children.map((c) => gen.get(c) ?? 0)) - 1;
}

/**
 * Distância de parentesco de cada pessoa à raiz — os antepassados mais antigos (a linha de topo de
 * cada árvore ligada): cada passo pai/filho conta 1 e cada casamento conta 2, porque o sangue pesa
 * mais do que o casamento.
 */
export function kinshipDistance(persons: Person[], unions: Union[], gen: Map<string, number>) {
  const dist = new Map<string, number>();
  const adj = new Map<string, [string, number][]>(persons.map((p) => [p.id, []]));
  const link = (a: string, b: string, w: number) => {
    adj.get(a)?.push([b, w]);
    adj.get(b)?.push([a, w]);
  };
  for (const u of unions) {
    const ps = [u.partnerA, u.partnerB].filter((p): p is string => !!p);
    if (ps.length === 2) link(ps[0], ps[1], 2);
    for (const c of u.children) ps.forEach((p) => link(p, c, 1));
    // irmãos sem pais conhecidos: como se passassem pelo pai/mãe em falta
    if (!ps.length) for (let i = 1; i < u.children.length; i++) link(u.children[0], u.children[i], 2);
  }
  // raiz de cada árvore ligada: quem está na linha mais alta dessa árvore
  const comp = new Map<string, number>();
  let n = 0;
  for (const p of persons) {
    if (comp.has(p.id)) continue;
    const stack = [p.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (comp.has(id)) continue;
      comp.set(id, n);
      adj.get(id)?.forEach(([to]) => stack.push(to));
    }
    n++;
  }
  const top = new Map<number, number>();
  const size = new Map<number, number>();
  for (const p of persons) {
    const c = comp.get(p.id)!;
    top.set(c, Math.min(top.get(c) ?? Infinity, gen.get(p.id) ?? 0));
    size.set(c, (size.get(c) ?? 0) + 1);
  }
  const open = new Set<string>();
  for (const p of persons)
    // quem não tem ligações não é raiz de nada (não ganha peso para ficar preso no sítio)
    if (size.get(comp.get(p.id)!)! > 1 && (gen.get(p.id) ?? 0) === top.get(comp.get(p.id)!)) {
      dist.set(p.id, 0);
      open.add(p.id);
    }
  // Dijkstra simples (árvores de família têm poucas centenas de pessoas)
  while (open.size) {
    let cur = "";
    for (const id of open) if (!cur || dist.get(id)! < dist.get(cur)!) cur = id;
    open.delete(cur);
    for (const [to, w] of adj.get(cur) ?? []) {
      const d = dist.get(cur)! + w;
      if (d < (dist.get(to) ?? Infinity)) {
        dist.set(to, d);
        open.add(to);
      }
    }
  }
  return dist;
}

/**
 * Ordem dos irmãos no desenho: pela data de nascimento, quando existe (a convenção em genealogia).
 * Os irmãos com data trocam de lugar só entre si, por ordem de nascimento; quem não tem data fica no
 * lugar da ordem guardada (a do texto). Uma data só com o ano conta como o início desse ano.
 */
function birthOrder(persons: Person[], unions: Union[]): Union[] {
  const born = new Map<string, number>();
  for (const p of persons) {
    const [y, m = 0, d = 0] = (p.birthDate ?? "").split("-").map(Number);
    if (y) born.set(p.id, y * 10000 + m * 100 + d);
  }
  return unions.map((u) => {
    const slots = u.children.map((c, i) => (born.has(c) ? i : -1)).filter((i) => i >= 0);
    if (slots.length < 2) return u;
    const byDate = slots.map((i) => u.children[i]).sort((a, b) => born.get(a)! - born.get(b)!);
    const children = [...u.children];
    slots.forEach((i, k) => (children[i] = byDate[k]));
    return children.every((c, i) => c === u.children[i]) ? u : { ...u, children };
  });
}

/** Peso de cada pessoa no desenho: quanto mais perto da raiz, mais pesa. */
const kinshipWeight = (d: number | undefined) => 1 + 4 / (1 + (d ?? 99));

/**
 * Quem casou com alguém mais perto da raiz e vem de uma família sem caminho para a raiz mais curto
 * do que através deste casamento (os pais dele ficam 4 passos mais longe do que os do cônjuge:
 * cônjuge +1, casamento +2, pais +1): fica com o cônjuge, e os pais e irmãos dele não o puxam nem
 * se colam ao casal — ficam junto dos seus, com a linha até ele mais longa. Ligações por outros
 * casamentos igualmente longos não contam.
 */
function detachedInLaws(blocks: string[][], unions: Union[], kin: Map<string, number>) {
  const parentUnion = new Map<string, Union>();
  for (const u of unions) for (const c of u.children) parentUnion.set(c, u);
  // distância à raiz da família de cada pessoa (o pai ou a mãe mais perto da raiz)
  const famDist = (m: string) => {
    const u = parentUnion.get(m)!;
    const ds = [u.partnerA, u.partnerB].filter((p): p is string => !!p).map((p) => kin.get(p) ?? Infinity);
    return ds.length ? Math.min(...ds) : Infinity;
  };
  const out = new Set<string>();
  for (const b of blocks) {
    const withParents = b.filter((m) => parentUnion.has(m));
    if (withParents.length < 2) continue;
    const best = Math.min(...withParents.map(famDist));
    for (const m of withParents) if (famDist(m) >= best + 4) out.add(m);
  }
  return out;
}

/**
 * Ilhas: famílias que só se ligam à árvore através de quem cedeu (casou com alguém mais perto da
 * raiz). Sem essa ligação ficam sem caminho para a raiz. Devolve a ilha de cada pessoa e, para cada
 * ilha, quem a liga à árvore.
 */
function islandsOf(persons: Person[], unions: Union[], detached: Set<string>, kin: Map<string, number>) {
  const adj = new Map<string, string[]>(persons.map((p) => [p.id, []]));
  for (const u of unions) {
    const all = [u.partnerA, u.partnerB, ...u.children.filter((c) => !detached.has(c))].filter((p): p is string => !!p);
    for (const a of all) adj.get(a)?.push(...all.filter((b) => b !== a));
  }
  const comp = new Map<string, number>();
  let n = 0;
  for (const p of persons) {
    if (comp.has(p.id)) continue;
    const stack = [p.id];
    while (stack.length) {
      const id = stack.pop()!;
      if (comp.has(id)) continue;
      comp.set(id, n);
      stack.push(...(adj.get(id) ?? []));
    }
    n++;
  }
  const rooted = new Set([...kin].filter(([, d]) => d === 0).map(([id]) => comp.get(id)));
  const island = new Map<string, number>();
  for (const p of persons) if (!rooted.has(comp.get(p.id))) island.set(p.id, comp.get(p.id)!);
  const links = new Map<number, string[]>();
  for (const u of unions)
    for (const c of u.children) {
      const i = [u.partnerA, u.partnerB].map((p) => (p ? island.get(p) : undefined)).find((v) => v !== undefined);
      if (detached.has(c) && i !== undefined && !island.has(c)) links.set(i, [...(links.get(i) ?? []), c]);
    }
  // só contam as ilhas presas à árvore por alguém que cedeu (as outras são árvores à parte)
  for (const [id, i] of island) if (!links.has(i)) island.delete(id);
  return { island, links };
}

/**
 * Pais em falta: num casal com filhos só com um dos pais, um "?" no lugar do outro (do género oposto;
 * um só por pessoa, para todos os filhos dela sem o outro progenitor); em irmãos sem pais conhecidos,
 * um "?" pai e um "?" mãe. Devolve as uniões com os "?" no lugar de quem falta. Ficam na geração do
 * cônjuge (ou logo acima dos filhos) e pesam como um cônjuge (ou um pai) verdadeiro.
 */
function missingParents(persons: Person[], unions: Union[], gen: Map<string, number>, kin: Map<string, number>) {
  const genderOf = new Map(persons.map((p) => [p.id, p.gender]));
  const opposite = (g: Gender | undefined): Gender => (g === "male" ? "female" : g === "female" ? "male" : "unknown");
  const missing = new Map<string, MissingParent>();
  const ghost = (id: string, gender: Gender, u: Union, g: number, d: number | undefined) => {
    const m = missing.get(id);
    if (m) m.unionIds.push(u.id);
    else {
      missing.set(id, { id, unionIds: [u.id], gender, childId: u.children[0] });
      gen.set(id, g);
      if (d !== undefined) kin.set(id, d);
    }
    return id;
  };
  const filled = unions.map((u) => {
    if (!u.children.length) return u;
    const p = u.partnerA ?? u.partnerB;
    if (p && !(u.partnerA && u.partnerB)) {
      const id = ghost(`?${p}`, opposite(genderOf.get(p)), u, gen.get(p) ?? 0, kin.has(p) ? kin.get(p)! + 2 : undefined);
      return u.partnerA ? { ...u, partnerB: id } : { ...u, partnerA: id };
    }
    if (!p && u.children.length > 1) {
      const g = Math.min(...u.children.map((c) => gen.get(c) ?? 0)) - 1;
      const ds = u.children.map((c) => kin.get(c)).filter((d): d is number => d !== undefined);
      const d = ds.length ? Math.min(...ds) + 1 : undefined;
      return { ...u, partnerA: ghost(`?${u.id}:pai`, "male", u, g, d), partnerB: ghost(`?${u.id}:mae`, "female", u, g, d) };
    }
    return u;
  });
  return { filled: new Map(filled.map((u) => [u.id, u])), missing: [...missing.values()] };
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

  return [...rows.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * Ordena as linhas para os filhos ficarem por baixo dos pais, mantendo casais e irmãos juntos:
 * - cada grupo de irmãos fica junto, pela ordem guardada (a do texto);
 * - um casal que liga duas famílias pertence à família onde está mais "a meio" dos irmãos (assim
 *   nenhuma família é partida; na outra fica na ponta, encostado);
 * - as famílias são ordenadas pela posição dos pais; quem não tem pais na árvore, pela posição
 *   dos filhos — em várias passagens, para cada geração acertar com as vizinhas.
 * Devolve também a família de cada bloco (`home`) e quem ficou com a família do cônjuge (`away`):
 * não está junto dos irmãos.
 */
function orderRows(rows: [number, number[]][], blocks: string[][], unions: Union[], detached: Set<string>) {
  const chainsByRow = new Map<number[], number[][]>();
  const parentUnion = new Map<string, Union>();
  for (const u of unions) for (const c of u.children) parentUnion.set(c, u);
  const blockOf = new Map<string, number>();
  blocks.forEach((b, bi) => b.forEach((id) => blockOf.set(id, bi)));
  const rowOf = new Map<number, number>();
  rows.forEach(([, r], k) => r.forEach((bi) => rowOf.set(bi, k)));
  const norm = new Map<number, number>();
  const refresh = (row: number[]) => row.forEach((bi, i) => norm.set(bi, (i + 0.5) / row.length));
  rows.forEach(([, r]) => refresh(r));

  const parentsBlock = (u: Union) => {
    const p = [u.partnerA, u.partnerB].find((x): x is string => !!x && blockOf.has(x));
    return p === undefined ? undefined : blockOf.get(p);
  };
  const sibIndex = (bi: number, u: Union) => Math.min(...blocks[bi].map((id) => u.children.indexOf(id)).filter((i) => i >= 0));
  // famílias (com pais numa linha de cima) a que cada bloco pertence; a família de quem casou com
  // alguém ligado à raiz, sem outra ligação, não conta (não fica com o casal nem se cola a ele)
  const groupsOf = (bi: number) =>
    [...new Set(blocks[bi].filter((id) => !detached.has(id)).map((id) => parentUnion.get(id)))].filter((u): u is Union => {
      const pb = u && parentsBlock(u);
      return pb !== undefined && rowOf.get(pb)! < rowOf.get(bi)!;
    });
  // casamentos de cada pessoa (quem tem vários cônjuges é o centro do bloco)
  const marriages = new Map<string, number>();
  for (const u of unions)
    if (u.partnerA && u.partnerB) for (const p of [u.partnerA, u.partnerB]) marriages.set(p, (marriages.get(p) ?? 0) + 1);
  const home = new Map<number, Union | undefined>();
  const away = new Set<string>();
  for (const [, row] of rows)
    for (const bi of row) {
      const gs = groupsOf(bi);
      const interior = (u: Union) => {
        const ms = row.filter((x) => groupsOf(x).some((g) => g.id === u.id)).sort((a, b) => sibIndex(a, u) - sibIndex(b, u));
        const i = ms.indexOf(bi);
        // empate (na ponta de famílias do mesmo tamanho): fica com a família de quem é o centro do bloco
        const member = blocks[bi].find((id) => u.children.includes(id));
        const hub = Math.min(9, member ? (marriages.get(member) ?? 0) : 0);
        return Math.min(i, ms.length - 1 - i) * 1000 + ms.length * 10 + hub;
      };
      home.set(bi, gs.sort((a, b) => interior(b) - interior(a))[0]);
      for (const id of blocks[bi]) {
        const u = parentUnion.get(id);
        if (u && u !== home.get(bi) && gs.includes(u)) away.add(id);
      }
    }
  const childPos = (bi: number) => {
    const xs = unions
      .filter((u) => parentsBlock(u) === bi)
      .flatMap((u) => u.children)
      .filter((c) => blockOf.has(c) && !detached.has(c))
      .map((c) => norm.get(blockOf.get(c)!)!);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined;
  };
  for (let pass = 0; pass < 6; pass++)
    for (const [, row] of rows) {
      // unidades: cada família (irmãos pela ordem guardada) ou um bloco sem pais na árvore
      type Unit = { id: string; key: number; members: number[]; u?: Union; left?: Unit; right?: Unit; guest?: boolean };
      const units = new Map<string, Unit>();
      for (const bi of row) {
        const u = home.get(bi);
        const id = u ? u.id : `b${bi}`;
        const unit = units.get(id) ?? { id, key: 0, members: [], u };
        unit.members.push(bi);
        units.set(id, unit);
      }
      for (const unit of units.values()) {
        if (unit.u) unit.members.sort((a, b) => sibIndex(a, unit.u!) - sibIndex(b, unit.u!));
        unit.key = unit.u ? norm.get(parentsBlock(unit.u)!)! : (childPos(unit.members[0]) ?? norm.get(unit.members[0])!);
      }
      // casal na ponta de uma família: a família do outro cônjuge cola-se desse lado
      for (const unit of units.values()) {
        if (!unit.u) continue;
        unit.members.forEach((bi, i) => {
          const atLeft = i === 0;
          const atRight = i === unit.members.length - 1;
          for (const g of groupsOf(bi)) {
            const other = units.get(g.id);
            if (!other || other === unit) continue;
            let side: "left" | "right" | undefined = atLeft && atRight ? (other.key < unit.key ? "left" : "right") : atLeft ? "left" : atRight ? "right" : undefined;
            if (side === "left" && !unit.left && !other.right) {
              unit.left = other;
              other.right = unit;
              other.guest = true;
            } else if (side === "right" && !unit.right && !other.left) {
              unit.right = other;
              other.left = unit;
              other.guest = true;
            }
          }
        });
      }
      // cadeias de famílias coladas, ordenadas pela posição média dos pais (as maiores pesam mais)
      const seen = new Set<Unit>();
      const chains: { key: number; list: number[] }[] = [];
      for (const start of units.values()) {
        if (seen.has(start)) continue;
        let first = start;
        const guard = new Set<Unit>();
        while (first.left && !guard.has(first.left)) {
          guard.add(first);
          first = first.left;
        }
        const chain: Unit[] = [];
        for (let cur: Unit | undefined = first; cur && !seen.has(cur); cur = cur.right) {
          seen.add(cur);
          chain.push(cur);
        }
        // onde a cadeia devia começar para cada bloco ficar por baixo dos pais (média por bloco);
        // as famílias que se colaram a um casal de outra família cedem: só contam as que têm o casal
        const hosts = chain.some((c) => !c.guest) ? chain.filter((c) => !c.guest) : chain;
        const slots = chain.flatMap((c, k) => {
          const j0 = chain.slice(0, k).reduce((a, x) => a + x.members.length, 0);
          return hosts.includes(c) ? c.members.map((_, m) => c.key * row.length - (j0 + m)) : [];
        });
        const desiredStart = slots.reduce((acc, d) => acc + d, 0) / slots.length;
        chains.push({ key: desiredStart, list: chain.flatMap((c) => c.members) });
      }
      chains.sort((a, b) => a.key - b.key);
      row.splice(0, row.length, ...chains.flatMap((c) => c.list));
      chainsByRow.set(row, chains.map((c) => c.list));
      refresh(row);
    }

  // cada cônjuge do lado da sua família (onde estão os pais de cada um)
  for (const [, row] of rows)
    row.forEach((bi, i) => {
      const b = blocks[bi];
      if (b.length !== 2) return;
      const side = (id: string) => {
        const u = parentUnion.get(id);
        const pb = u && parentsBlock(u);
        if (pb !== undefined) return norm.get(pb)!;
        // sem pais: fica do lado de fora do grupo de irmãos do outro
        const mine = home.get(bi);
        const sibs = mine ? row.filter((x) => x !== bi && home.get(x)?.id === mine.id).map((x) => row.indexOf(x)) : [];
        if (!sibs.length) return undefined;
        return sibs.reduce((a, c) => a + c, 0) / sibs.length < i ? Infinity : -Infinity;
      };
      const [l, r] = [side(b[0]), side(b[1])];
      if (l !== undefined && r !== undefined && l > r) b.reverse();
      else if (l === undefined && r === -Infinity) b.reverse();
      else if (r === undefined && l === Infinity) b.reverse();
    });
  return { chains: rows.map(([, row]) => chainsByRow.get(row) ?? row.map((bi) => [bi])), home, away };
}

/** Espaço mínimo entre blocos vizinhos na mesma linha. */
const BLOCK_GAP = 40;
/** Espaço vertical entre gerações (para o ponto do casal e as faixas das linhas). */
const ROW_GAP = 92;

/**
 * Posições mais próximas das desejadas (`target`, x à esquerda de cada bloco) mantendo a ordem
 * e o espaço mínimo entre blocos — regressão isotónica (pool adjacent violators).
 */
function placeRow(target: number[], widths: number[], weights: number[] = target.map(() => 1)) {
  // x_i = y_i + offset_i, com y não decrescente
  const offset: number[] = [];
  let acc = 0;
  for (let i = 0; i < widths.length; i++) {
    offset.push(acc);
    acc += widths[i] + BLOCK_GAP;
  }
  // cada bloco puxa com o seu peso: quando não cabem todos, quem pesa mais fica mais perto do sítio certo
  const pools: { sum: number; w: number; n: number }[] = [];
  for (let i = 0; i < target.length; i++) {
    pools.push({ sum: (target[i] - offset[i]) * weights[i], w: weights[i], n: 1 });
    while (pools.length > 1 && pools[pools.length - 2].sum / pools[pools.length - 2].w > pools[pools.length - 1].sum / pools[pools.length - 1].w) {
      const top = pools.pop()!;
      pools[pools.length - 1].sum += top.sum;
      pools[pools.length - 1].w += top.w;
      pools[pools.length - 1].n += top.n;
    }
  }
  const out: number[] = [];
  for (const p of pools) for (let k = 0; k < p.n; k++) out.push(p.sum / p.w + offset[out.length]);
  return out;
}

/**
 * Desenho de uma parte da árvore (a principal ou uma ilha): uma linha por geração, casais lado a
 * lado (blocos), irmãos juntos pela ordem família a família, e filhos centrados por baixo dos pais.
 * Várias passagens alternadas puxam cada grupo de filhos para debaixo do ponto do casal e cada casal
 * para cima do centro dos filhos. Usa as gerações e os pesos da árvore toda; decide só os x — os y
 * vêm de fora, porque as linhas são comuns a todas as partes.
 */
function layoutPart(
  persons: Person[],
  unions: Union[],
  mode: LayoutMode,
  gen: Map<string, number>,
  kin: Map<string, number>,
  detached: Set<string>,
  globalParent: Map<string, Union>,
  /** as uniões com os pais em falta ("?") no lugar de quem falta */
  filled: Map<string, Union>,
) {
  const blocks = coupleBlocks(persons, unions);
  const blockGen = (b: string[]) => Math.max(...b.map((id) => gen.get(id) ?? 0));
  const rows = familyOrder(blocks, unions, blockGen);
  // quem está mais perto da raiz pesa mais quando nem todos os filhos cabem por baixo dos pais
  const weight = (id: string) => kinshipWeight(kin.get(id));
  const { chains, home, away } = orderRows(rows, blocks, unions, detached); // filhos por baixo dos pais, casais e irmãos juntos
  const parentUnion = new Map<string, Union>();
  for (const u of unions) for (const c of u.children) parentUnion.set(c, u);

  // ---------- forma de cada bloco (casal na horizontal ou na vertical) ----------
  const vertical = (bi: number) => mode.couplesVertical && blocks[bi].length >= 2;
  // com vários cônjuges (3 ou mais no bloco), cada casamento tem o seu ponto do lado direito
  const sideDots = (bi: number) => vertical(bi) && blocks[bi].length > 2;
  // na vertical, fica em cima o cônjuge da família a que o casal pertence (a linha dos pais chega-lhe
  // por cima); quem cedeu (os pais estão noutra parte do desenho) conta como sem pais e fica em baixo
  blocks.forEach((b, bi) => vertical(bi) && !parentUnion.has(b[0]) && parentUnion.has(b[1]) && b.reverse());

  // ---------- pais em falta ("?") ----------
  // Entram depois de decidida a ordem, para não a mudar (qualquer mudança na ordem rearruma a árvore
  // toda). O "?" de um casal com um só progenitor fica no bloco dele, por baixo; com outro cônjuge, o
  // progenitor fica ao meio, como quem tem vários cônjuges. Daqui para a frente as uniões têm os "?".
  unions = unions.map((u) => ({ ...filled.get(u.id)!, children: u.children }));
  const blockOfId = new Map<string, number>();
  blocks.forEach((b, bi) => b.forEach((id) => blockOfId.set(id, bi)));
  for (const u of unions) {
    const ghost = [u.partnerA, u.partnerB].find((p): p is string => !!p && isMissingId(p));
    const p = ghost && (u.partnerA === ghost ? u.partnerB : u.partnerA);
    if (!ghost || !p || isMissingId(p) || blockOfId.has(ghost) || !blockOfId.has(p)) continue;
    const b = blocks[blockOfId.get(p)!];
    if (b.length === 2) b.splice(0, 2, b.find((x) => x !== p)!, p);
    b.push(ghost);
    blockOfId.set(ghost, blockOfId.get(p)!);
  }
  // irmãos sem pais conhecidos: o "?" pai e o "?" mãe entram no fim, num bloco novo (ver mais abaixo)
  const ghostPairs = unions.filter(
    (u) => u.partnerA && u.partnerB && isMissingId(u.partnerA) && isMissingId(u.partnerB) && u.children.some((c) => blockOfId.has(c)),
  );

  const where = new Map<string, { block: number; index: number }>();
  blocks.forEach((b, bi) => b.forEach((id, i) => where.set(id, { block: bi, index: i })));
  const pOff = (bi: number, i: number) =>
    vertical(bi) ? { dx: 0, dy: i * (PERSON_H + COUPLE_VGAP) } : { dx: i * (PERSON_W + COUPLE_GAP), dy: 0 };
  // na vertical com vários cônjuges, cada casamento tem a sua linha do lado direito (lado a lado); os
  // vários casais de uma pessoa com o mesmo "?" (filhos sem o outro progenitor) partilham a linha
  const SIDE_LANE = 16;
  const pairOf = (u: Union) => [u.partnerA, u.partnerB].sort().join(" ");
  const sideLanes = (bi: number) => [
    ...new Set(
      unions
        .filter((u) => u.partnerA && u.partnerB && where.get(u.partnerA)?.block === bi)
        .sort((a, b) => Math.min(...[a.partnerA!, a.partnerB!].map((p) => where.get(p)!.index)) - Math.min(...[b.partnerA!, b.partnerB!].map((p) => where.get(p)!.index)))
        .map(pairOf),
    ),
  ];
  const sideLaneCount = (bi: number) => sideLanes(bi).length;
  const bW = (bi: number) =>
    sideDots(bi)
      ? PERSON_W + 8 + sideLaneCount(bi) * SIDE_LANE
      : vertical(bi)
        ? PERSON_W
        : (blocks[bi].length - 1) * (PERSON_W + COUPLE_GAP) + PERSON_W;
  const bH = (bi: number) => (vertical(bi) ? blocks[bi].length * PERSON_H + (blocks[bi].length - 1) * COUPLE_VGAP : PERSON_H);

  // ponto de cada casal, relativo ao bloco (x ao centro; y é o centro do ponto)
  const unionLocalX = new Map<string, number>();
  const unionLocalY = new Map<string, number>();
  const unionBlock = new Map<string, number>();
  const unionPoint = (u: Union) => {
    const ps = [u.partnerA, u.partnerB].filter((p): p is string => !!p && where.has(p));
    if (!ps.length) return;
    const bi = where.get(ps[0])!.block;
    unionBlock.set(u.id, bi);
    if (sideDots(bi) && ps.length === 2) {
      // do lado direito, à altura do meio entre os dois cartões deste casamento, cada um na sua faixa
      const ys = ps.map((p) => pOff(bi, where.get(p)!.index).dy + PERSON_H / 2);
      const lane = sideLanes(bi).indexOf(pairOf(u));
      unionLocalX.set(u.id, PERSON_W + 8 + (lane + 0.5) * SIDE_LANE);
      unionLocalY.set(u.id, (ys[0] + ys[1]) / 2);
    } else {
      const xs = ps.map((p) => pOff(bi, where.get(p)!.index).dx + PERSON_W / 2);
      unionLocalX.set(u.id, xs.reduce((a, c) => a + c, 0) / xs.length);
      unionLocalY.set(u.id, bH(bi) + UNION_DROP + UNION_SIZE / 2);
    }
  };
  unions.forEach(unionPoint);

  // ---------- unidades: um bloco, ou uma coluna de irmãos sem descendência ----------
  /** `i`: número da unidade nesta parte (índice das posições e dos puxões) */
  type Unit = { i: number; blocks: number[]; off: Map<number, { dx: number; dy: number }>; w: number; h: number };
  const hasKids = new Set(unions.filter((u) => u.children.length).flatMap((u) => [u.partnerA, u.partnerB]).filter(Boolean) as string[]);
  const isLeaf = (bi: number) => blocks[bi].every((id) => !hasKids.has(id));
  const familyOf = (bi: number) => blocks[bi].map((id) => parentUnion.get(id)).find(Boolean);
  const unitOf = new Map<number, Unit>();
  let unitCount = 0;
  const unitRows: Unit[][] = rows.map(([, row]) => {
    const units: Unit[] = [];
    for (let i = 0; i < row.length; ) {
      const fam = familyOf(row[i]);
      if (mode.leavesVertical && fam && isLeaf(row[i])) {
        const run: number[] = [];
        for (let j = i; j < row.length && isLeaf(row[j]) && familyOf(row[j])?.id === fam.id; j++) run.push(row[j]);
        if (run.length >= 2) {
          const off = new Map<number, { dx: number; dy: number }>();
          let y = 0;
          for (const bi of run) {
            off.set(bi, { dx: STACK_INDENT, dy: y });
            y += bH(bi) + STACK_GAP;
          }
          const unit = { i: unitCount++, blocks: run, off, w: STACK_INDENT + Math.max(...run.map(bW)), h: y - STACK_GAP };
          run.forEach((bi) => unitOf.set(bi, unit));
          units.push(unit);
          i += run.length;
          continue;
        }
      }
      const unit = { i: unitCount++, blocks: [row[i]], off: new Map([[row[i], { dx: 0, dy: 0 }]]), w: bW(row[i]), h: bH(row[i]) };
      unitOf.set(row[i], unit);
      units.push(unit);
      i++;
    }
    return units;
  });
  // cadeias de famílias (para a pesquisa de trocas) em unidades
  const unitChains: Unit[][][] = chains.map((cs) => {
    const seen = new Set<Unit>();
    return cs
      .map((c) => c.map((bi) => unitOf.get(bi)!).filter((un) => !seen.has(un) && (seen.add(un), true)))
      .filter((c) => c.length);
  });
  // filhos dos vários casamentos da mesma pessoa (meios-irmãos) começam juntos e ficam juntos nas trocas:
  // senão a pesquisa de trocas separava-os e o pai (ao meio, entre os cônjuges) não ficava por cima de
  // nenhum dos grupos (os filhos do Suleiman Mussa com a Meru iam para a ponta, a 2300 px dele)
  const hubOf = (un: Unit) => {
    const u = home.get(un.blocks[0]);
    const p = u && (u.partnerA ?? u.partnerB);
    return p ? blockOfId.get(p) : undefined;
  };
  for (const cs of unitChains)
    for (let i = cs.length - 2; i >= 0; i--) {
      const a = hubOf(cs[i][0]);
      if (a !== undefined && a === hubOf(cs[i + 1][0])) cs.splice(i, 2, [...cs[i], ...cs[i + 1]]);
    }
  // irmãos sem descendência encostam-se ao irmão mais próximo que tem família (o da esquerda; sem esse,
  // o da direita) e acompanham-no. Senão ficavam por baixo do ponto dos pais e, quando esse irmão ia
  // para cima dos seus filhos, ficavam sozinhos longe dele (a Katija a 1600 px das irmãs Aissa e Halima)
  const cling = new Map<Unit, { anchor: Unit; dx: number }>();
  const familyKey = (un: Unit) => home.get(un.blocks[0])?.id;
  const isLeafUnit = (un: Unit) => un.blocks.every(isLeaf);
  // dentro de cada cadeia (a pesquisa de trocas move cadeias inteiras: quem está seguido continua seguido)
  for (const chain of unitChains.flat()) {
    let i = 0;
    while (i < chain.length) {
      // irmãos seguidos da mesma família, pela ordem dos irmãos
      const h = familyKey(chain[i]);
      let j = i + 1;
      while (h !== undefined && j < chain.length && familyKey(chain[j]) === h) j++;
      const sibs = chain.slice(i, j);
      sibs.forEach((un, p) => {
        if (!isLeafUnit(un)) return;
        let q = p - 1;
        while (q >= 0 && isLeafUnit(sibs[q])) q--;
        if (q >= 0) return void cling.set(un, { anchor: sibs[q], dx: sibs.slice(q, p).reduce((a, x) => a + x.w + BLOCK_GAP, 0) });
        q = p + 1;
        while (q < sibs.length && isLeafUnit(sibs[q])) q++;
        if (q < sibs.length) cling.set(un, { anchor: sibs[q], dx: -sibs.slice(p, q).reduce((a, x) => a + x.w + BLOCK_GAP, 0) });
      });
      i = j;
    }
  }

  // ---------- posições horizontais ----------
  // A pesquisa de trocas abaixo repete o acerto centenas de vezes e só os x das unidades mudam: tudo o
  // resto (onde fica cada pessoa e cada ponto dentro da sua unidade, pesos, filhos de cada casal por
  // linha) é calculado uma vez aqui. As contas são as mesmas, pela mesma ordem.
  const xs = new Float64Array(unitCount + ghostPairs.length);
  const blockX = (bi: number) => xs[unitOf.get(bi)!.i] + unitOf.get(bi)!.off.get(bi)!.dx;
  type Spot = { un: Unit; dx: number; px: number };
  const spotOf = new Map<string, Spot>();
  for (const [id, { block, index }] of where) {
    const un = unitOf.get(block)!;
    spotOf.set(id, { un, dx: un.off.get(block)!.dx, px: pOff(block, index).dx });
  }
  const at = (s: Spot) => xs[s.un.i] + s.dx + s.px + PERSON_W / 2;
  const centerOf = (id: string) => at(spotOf.get(id)!);
  const familyUnions = unions.filter((u) => unionLocalX.has(u.id) && u.children.some((c) => where.has(c)));
  const unionSpot = new Map<string, { un: Unit; dx: number; lx: number }>();
  for (const u of unions) {
    if (!unionLocalX.has(u.id)) continue;
    const bi = unionBlock.get(u.id)!;
    unionSpot.set(u.id, { un: unitOf.get(bi)!, dx: unitOf.get(bi)!.off.get(bi)!.dx, lx: unionLocalX.get(u.id)! });
  }
  const unionX = (u: Union) => {
    const s = unionSpot.get(u.id)!;
    return xs[s.un.i] + s.dx + s.lx;
  };
  // filhos casados com alguém de outra geração ficam noutra linha: cada linha de filhos conta à parte
  // (o "meio" entre filhos de linhas diferentes não diz se estão perto dos pais);
  // quem ficou com o cônjuge não conta nem é puxado pelos pais (senão o casal fica a meio caminho);
  // o mesmo para quem ficou na família do cônjuge, longe dos irmãos: contá-lo no "meio" do grupo
  // deixava um irmão sozinho do lado oposto, longe dos pais, com o meio dos dois certo por baixo deles
  const unitRowIndex = new Map<Unit, number>();
  unitRows.forEach((row, k) => row.forEach((un) => unitRowIndex.set(un, k)));
  const kidRows = new Map<string, { row: number; kids: Spot[] }[]>();
  // pais com todos os filhos casados para fora (com a família do cônjuge): ficam perto deles. Só os pais
  // vão ter com os filhos, que não são puxados. Senão nada os prendia ao resto da árvore: a Zuleika e o
  // Vali (os dois filhos casaram para fora; o Vali está com a família dela) e os pais dela ficavam na
  // ponta, e arrastavam a ilha da Rossana e do Abdul Cadre para longe
  const onlyAway = new Set<string>();
  for (const u of familyUnions) {
    const rowsOf = (keep: (c: string) => boolean) => {
      const byRow = new Map<number, Spot[]>();
      for (const c of u.children) {
        if (!where.has(c) || !keep(c)) continue;
        const s = spotOf.get(c)!;
        const k = unitRowIndex.get(s.un)!;
        byRow.set(k, [...(byRow.get(k) ?? []), s]);
      }
      return [...byRow].map(([row, kids]) => ({ row, kids }));
    };
    let groups = rowsOf((c) => !detached.has(c) && !away.has(c));
    if (!groups.length) {
      groups = rowsOf(() => true);
      if (groups.length) onlyAway.add(u.id);
    }
    kidRows.set(u.id, groups);
  }
  const groupCenter = (kids: Spot[]) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of kids) {
      const v = at(s);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return (lo + hi) / 2;
  };
  const rowGroups = (u: Union) => kidRows.get(u.id)!.map((g) => ({ center: groupCenter(g.kids), n: g.kids.length }));
  // por linha: os casais com filhos nessa linha (para baixo) e os casais dessa linha (para cima)
  const downOf = unitRows.map((_, k) =>
    familyUnions.filter((u) => !onlyAway.has(u.id)).flatMap((u) => kidRows.get(u.id)!.filter((g) => g.row === k).map((g) => ({ u, kids: g.kids }))),
  );
  const upOf = unitRows.map((_, k) => familyUnions.filter((u) => unitRowIndex.get(unionSpot.get(u.id)!.un) === k));
  const unitWeight = new Float64Array(unitCount);
  for (const un of unitRows.flat()) unitWeight[un.i] = Math.max(...un.blocks.flatMap((bi) => blocks[bi].map(weight)));
  const unionWeight = new Map(
    familyUnions.map((u) => [u.id, Math.max(...[u.partnerA, u.partnerB, ...u.children].filter((p): p is string => !!p).map(weight))]),
  );
  // cada unidade anda a média dos puxões que recebe (somados pela ordem em que chegam)
  const pullSum = new Float64Array(unitCount);
  const pullN = new Uint32Array(unitCount);
  const want = new Float64Array(unitCount);
  const settle = (row: Unit[]) => {
    for (const un of row) want[un.i] = xs[un.i] + (pullN[un.i] ? pullSum[un.i] / pullN[un.i] : 0);
    // o irmão sem descendência quer ficar encostado ao irmão com família, onde quer que este vá
    for (const un of row) {
      const c = cling.get(un);
      if (c) want[un.i] = want[c.anchor.i] + c.dx;
    }
    for (const un of row) pullSum[un.i] = pullN[un.i] = 0;
    placeRow(row.map((un) => want[un.i]), row.map((un) => un.w), row.map((un) => unitWeight[un.i])).forEach((v, i) => (xs[row[i].i] = v));
  };
  const push = (un: Unit, d: number) => {
    pullSum[un.i] += d;
    pullN[un.i]++;
  };
  const down = () => {
    unitRows.forEach((row, k) => {
      for (const { u, kids } of downOf[k]) {
        const d = unionX(u) - groupCenter(kids);
        for (const s of kids) push(s.un, d);
      }
      settle(row);
    });
  };
  const up = () => {
    for (let k = unitRows.length - 1; k >= 0; k--) {
      for (const u of upOf[k]) {
        // o casal vai para cima dos filhos, pesando cada linha pelo número de filhos que lá estão
        const gs = rowGroups(u);
        const n = gs.reduce((a, g) => a + g.n, 0);
        if (n) push(unionSpot.get(u.id)!.un, gs.reduce((a, g) => a + g.center * g.n, 0) / n - unionX(u));
      }
      settle(unitRows[k]);
    }
  };
  const place = () => {
    // posição inicial: cada linha encostada à esquerda
    for (const row of unitRows) row.forEach((un, i) => (xs[un.i] = i === 0 ? 0 : xs[row[i - 1].i] + row[i - 1].w + BLOCK_GAP));
    for (let i = 0; i < 8; i++) {
      down();
      up();
    }
    down(); // no fim, os filhos ficam por baixo dos pais
  };
  // quão longe ficam, no total, os filhos dos pais
  const cost = () =>
    familyUnions.reduce((acc, u) => acc + unionWeight.get(u.id)! * rowGroups(u).reduce((a, g) => a + Math.abs(g.center - unionX(u)), 0), 0);

  // pesquisa de trocas: move grupos de famílias numa linha se os filhos ficarem, no total, mais perto dos pais
  place();
  let best = cost();
  for (let round = 0, improved = true; improved && round < 4; round++) {
    improved = false;
    unitRows.forEach((row, k) => {
      const cs = unitChains[k];
      for (let i = 0; i < cs.length; i++)
        for (let j = 0; j < cs.length; j++) {
          if (j === i) continue;
          const [moved] = cs.splice(i, 1);
          cs.splice(j, 0, moved);
          row.splice(0, row.length, ...cs.flat());
          place();
          const c = cost();
          if (c < best - 1) {
            best = c;
            improved = true;
          } else {
            cs.splice(j, 1);
            cs.splice(i, 0, moved);
            row.splice(0, row.length, ...cs.flat());
          }
        }
    });
  }
  place();

  // aproximar as famílias: fecha os corredores vazios que atravessam todas as linhas de cima a baixo.
  // Tudo o que está à direita de um corredor anda para a esquerda: ninguém se cruza nem se sobrepõe,
  // e as ligações que atravessam o corredor só encurtam. Entre fechos, os pais e os filhos voltam a
  // alinhar-se; o último fecho não desalinha ninguém.
  const collapse = () => {
    const spans = unitRows.flat().map((un) => [xs[un.i], xs[un.i] + un.w] as const).sort((a, b) => a[0] - b[0]);
    const cuts: { at: number; by: number }[] = [];
    let reach = spans.length ? spans[0][1] : 0;
    for (const [a, b] of spans) {
      if (a - reach > BLOCK_GAP) cuts.push({ at: a, by: a - reach - BLOCK_GAP });
      reach = Math.max(reach, b);
    }
    for (const un of unitRows.flat()) {
      const by = cuts.filter((c) => xs[un.i] >= c.at).reduce((acc, c) => acc + c.by, 0);
      if (by) xs[un.i] -= by;
    }
    return cuts.length > 0;
  };
  for (let round = 0; round < 6 && collapse(); round++) {
    up();
    down();
  }
  collapse();

  const pulledByParents = (un: Unit) => un.blocks.some((bi) => blocks[bi].some((id) => unionLocalX.has(parentUnion.get(id)?.id ?? "")));
  // quem não tem pais neste desenho fica por cima do meio dos filhos: a última passagem (de cima para
  // baixo) ainda pode ter empurrado os filhos para o lado, e só ele pode ir ter com eles (o casal Mahomed
  // Issá e Mariamo ficava 350 px ao lado dos filhos). Anda no espaço livre entre os vizinhos da linha,
  // sem mexer em mais ninguém.
  for (const row of unitRows) {
    const s = [...row].sort((a, b) => xs[a.i] - xs[b.i]);
    s.forEach((un, k) => {
      if (pulledByParents(un)) return;
      const shifts = familyUnions
        .filter((u) => unionSpot.get(u.id)!.un === un)
        .flatMap((u) => {
          const gs = rowGroups(u);
          const n = gs.reduce((a, g) => a + g.n, 0);
          return n ? [gs.reduce((a, g) => a + g.center * g.n, 0) / n - unionX(u)] : [];
        });
      if (!shifts.length) return;
      const lo = k > 0 ? xs[s[k - 1].i] + s[k - 1].w + BLOCK_GAP : -Infinity;
      const hi = k < s.length - 1 ? xs[s[k + 1].i] - BLOCK_GAP - un.w : Infinity;
      xs[un.i] = Math.min(hi, Math.max(lo, xs[un.i] + shifts.reduce((a, d) => a + d, 0) / shifts.length));
    });
  }

  // pode andar d para encostar a um vizinho (ver `layoutTree()`)? Só se continuar perto da família: a 3
  // cartões do filho mais perto e sem se afastar mais de 400 px dos pais; quem não tem nem uns nem
  // outros neste desenho, até 4 cartões
  const CARD = PERSON_W + BLOCK_GAP;
  const canShift = (un: Unit, d: number) => {
    const own = familyUnions.filter((u) => unionSpot.get(u.id)!.un === un);
    const kidsOk = own.every((u) => {
      const kids = kidRows.get(u.id)!.flatMap((g) => g.kids.map(at));
      return !kids.length || Math.min(...kids.map((c) => Math.abs(c - unionX(u) - d))) <= 3 * CARD;
    });
    const center = xs[un.i] + un.w / 2;
    const ups = un.blocks.flatMap((bi) => blocks[bi].map((id) => parentUnion.get(id))).filter((u): u is Union => !!u && unionLocalX.has(u.id));
    const parentsOk = ups.every((u) => Math.abs(unionX(u) - center - d) - Math.abs(unionX(u) - center) <= 400);
    const family = ups.length > 0 || own.some((u) => kidRows.get(u.id)!.length > 0);
    return kidsOk && parentsOk && (family || Math.abs(d) <= 4 * CARD);
  };

  // irmãos sem pais conhecidos e sem descendência ficam onde calhou (nada os puxa): encostados ao irmão
  // que está ao lado na linha, sem ninguém pelo meio (não mexe em mais nada)
  for (const row of unitRows) {
    const s = [...row].sort((a, b) => xs[a.i] - xs[b.i]);
    s.forEach((un, k) => {
      if (!isLeafUnit(un) || pulledByParents(un)) return;
      const mine = new Set(un.blocks.flatMap((bi) => blocks[bi].map((id) => parentUnion.get(id)).filter(Boolean)));
      const sibling = (o: Unit | undefined) => !!o && o.blocks.some((bi) => blocks[bi].some((id) => mine.has(parentUnion.get(id))));
      if (sibling(s[k - 1])) xs[un.i] = xs[s[k - 1].i] + s[k - 1].w + BLOCK_GAP;
      else if (sibling(s[k + 1])) xs[un.i] = xs[s[k + 1].i] - un.w - BLOCK_GAP;
    });
  }

  // irmãos sem pais conhecidos: o "?" pai e o "?" mãe por cima deles, no espaço livre da linha de cima
  // mais perto do meio dos irmãos (acima da linha de topo, se for preciso). Entram no fim, sem mexer
  // em mais nada.
  for (const u of ghostPairs) {
    const bi = blocks.push([u.partnerA!, u.partnerB!]) - 1;
    blocks[bi].forEach((id, i) => where.set(id, { block: bi, index: i }));
    unionPoint(u);
    const un: Unit = { i: unitCount++, blocks: [bi], off: new Map([[bi, { dx: 0, dy: 0 }]]), w: bW(bi), h: bH(bi) };
    unitOf.set(bi, un);
    unionSpot.set(u.id, { un, dx: 0, lx: unionLocalX.get(u.id)! });
    const g = gen.get(u.partnerA!)!;
    let k = rows.findIndex(([rg]) => rg >= g);
    if (k < 0) k = rows.length;
    if (rows[k]?.[0] !== g) {
      rows.splice(k, 0, [g, []]);
      unitRows.splice(k, 0, []);
    }
    rows[k][1].push(bi);
    const kids = u.children.filter((c) => where.has(c)).map(centerOf);
    const want = (Math.min(...kids) + Math.max(...kids)) / 2 - unionLocalX.get(u.id)!;
    const taken = unitRows[k].map((o) => [xs[o.i] - BLOCK_GAP, xs[o.i] + o.w + BLOCK_GAP]);
    const free = (x: number) => taken.every(([a, b]) => x + un.w <= a || x >= b);
    xs[un.i] = [want, ...taken.flatMap(([a, b]) => [a - un.w, b])].filter(free).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
    unitRows[k].push(un);
  }

  // ---------- resultado: as alturas e extensões de cada linha, e quem escreve as posições ----------
  const rowGen = rows.map(([g]) => g);
  const rowHeights = new Map<number, number>();
  const extents = new Map<number, [number, number]>();
  unitRows.forEach((row, k) => {
    if (!row.length) return;
    rowHeights.set(rowGen[k], Math.max(PERSON_H, ...row.map((un) => un.h)));
    extents.set(rowGen[k], [Math.min(...row.map((un) => xs[un.i])), Math.max(...row.map((un) => xs[un.i] + un.w))]);
  });
  const rowOfUnit = new Map<Unit, number>();
  unitRows.forEach((row, k) => row.forEach((un) => rowOfUnit.set(un, k)));
  const unionById = new Map(unions.map((u) => [u.id, u]));

  /** Escreve as posições desta parte, deslocada de dx, com a altura de cada geração (rowY). */
  const render = (out: LayoutResult, dx: number, rowY: Map<number, number>, prefix: string) => {
    const bx = (bi: number) => blockX(bi) + dx;
    const blockY = (bi: number) => rowY.get(rowGen[rowOfUnit.get(unitOf.get(bi)!)!])! + unitOf.get(bi)!.off.get(bi)!.dy;
    blocks.forEach((b, bi) =>
      b.forEach((id, i) => out.persons.set(id, { x: bx(bi) + pOff(bi, i).dx, y: blockY(bi) + pOff(bi, i).dy })),
    );
    for (const u of unions) {
      if (unionLocalX.has(u.id)) {
        const bi = unionBlock.get(u.id)!;
        out.unions.set(u.id, { x: unionX(u) + dx - UNION_SIZE / 2, y: blockY(bi) + unionLocalY.get(u.id)! - UNION_SIZE / 2 });
        out.unionFloor.set(u.id, blockY(bi) + bH(bi) + 8);
        if (vertical(bi) && u.partnerA && u.partnerB) (sideDots(bi) ? out.sideUnions : out.verticalUnions).add(u.id);
      } else if (u.children.some((c) => where.has(c))) {
        // irmãos sem pais conhecidos: ponto por cima do grupo
        const kids = u.children.filter((c) => where.has(c)).map((c) => out.persons.get(c)!);
        const cx = (Math.min(...kids.map((k) => k.x)) + Math.max(...kids.map((k) => k.x)) + PERSON_W) / 2;
        out.unions.set(u.id, { x: cx - UNION_SIZE / 2, y: Math.min(...kids.map((k) => k.y)) - ROW_GAP / 2 });
      }
    }
    blocks.forEach((b, bi) => {
      if (vertical(bi)) {
        out.frames.push({ id: `f${prefix}${bi}`, x: bx(bi) - 8, y: blockY(bi) - 8, w: PERSON_W + 16, h: bH(bi) + 16 });
        // quem não está em cima e tem pais na árvore recebe a linha pela esquerda (não atravessa os cartões de cima)
        b.forEach((id, i) => i > 0 && globalParent.has(id) && out.stacked.set(id, bx(bi) - 16));
      }
      const un = unitOf.get(bi)!;
      if (un.blocks.length > 1)
        // coluna de irmãos: a linha desce pelo recuo e entra em cada cartão pela esquerda
        for (const id of b) if (globalParent.has(id) && !out.stacked.has(id)) out.stacked.set(id, xs[un.i] + dx + STACK_INDENT / 2);
    });
  };
  return {
    rowHeights,
    extents,
    render,
    personX: (id: string) => centerOf(id),
    unionPointX: (id: string) => (unionLocalX.has(id) ? unionX(unionById.get(id)!) : 0),
    /** as unidades desta parte, para encostar quem ficou sozinho na linha (na árvore toda) */
    units: () =>
      unitRows.flatMap((row, k) =>
        row.map((un) => ({
          gen: rowGen[k],
          x: xs[un.i],
          w: un.w,
          canShift: (d: number) => canShift(un, d),
          shift: (d: number) => void (xs[un.i] += d),
        })),
      ),
  };
}

/**
 * Layout da árvore. A árvore principal é desenhada primeiro; cada ilha (família que só se liga à
 * árvore por quem cedeu) é desenhada à parte, com os pais por cima dos filhos, e encaixada inteira no
 * espaço livre ao lado da árvore — do lado e o mais perto possível de quem a liga, sem tapar nada.
 */
export async function layoutTree(persons: Person[], unions: Union[], mode: LayoutMode = DEFAULT_MODE): Promise<LayoutResult> {
  unions = birthOrder(persons, unions); // irmãos por data de nascimento, quando existe
  const gen = generations(persons, unions);
  const kin = kinshipDistance(persons, unions, gen);
  const detached = detachedInLaws(coupleBlocks(persons, unions), unions, kin);
  const { island, links } = islandsOf(persons, unions, detached, kin);
  // só as famílias pequenas ficam à parte: uma grande (10 pessoas ou mais) encaixada ao lado da árvore
  // ficava um bloco afastado de tudo (a da Rossana e do Abdul Cadre, 19 pessoas, ficava à direita, longe
  // do resto) e fica dentro da árvore
  const islandSize = new Map<number, number>();
  for (const i of island.values()) islandSize.set(i, (islandSize.get(i) ?? 0) + 1);
  for (const [id, i] of [...island]) if (islandSize.get(i)! >= 10) island.delete(id);
  // pais em falta (cartões "?"): só entram no desenho depois de decidida a ordem de cada linha
  const { filled, missing } = missingParents(persons, unions, gen, kin);
  const globalParent = new Map<string, Union>();
  for (const u of unions) for (const c of u.children) globalParent.set(c, u);
  const islandOf = (u: Union) => {
    const ps = [u.partnerA, u.partnerB].filter((p): p is string => !!p);
    return ps.length ? ps.map((p) => island.get(p)).find((i) => i !== undefined) : island.get(u.children[0]);
  };

  const main = layoutPart(
    persons.filter((p) => !island.has(p.id)),
    unions.filter((u) => islandOf(u) === undefined),
    mode,
    gen,
    kin,
    detached,
    globalParent,
    filled,
  );
  type Part = ReturnType<typeof layoutPart>;
  const placed: { part: Part; dx: number; prefix: string }[] = [{ part: main, dx: 0, prefix: "" }];

  // ilhas: encaixadas uma a uma; de cada vez, a que fica mais perto de quem a liga (somando as linhas)
  const parts = new Map<number, Part>();
  for (const i of new Set(island.values()))
    parts.set(
      i,
      layoutPart(
        persons.filter((p) => island.get(p.id) === i),
        unions.filter((u) => islandOf(u) === i).map((u) => ({ ...u, children: u.children.filter((c) => island.get(c) === i) })),
        mode,
        gen,
        kin,
        detached,
        globalParent,
        filled,
      ),
    );
  const left = new Map<number, number>();
  const right = new Map<number, number>();
  for (const [g, [a, b]] of main.extents) {
    left.set(g, a);
    right.set(g, b);
  }
  const fit = (i: number, side: -1 | 1) => {
    const part = parts.get(i)!;
    // o mais perto possível da árvore sem tapar nada em nenhuma das linhas da ilha
    let dx = side < 0 ? Infinity : -Infinity;
    for (const [g, [a, b]] of part.extents) {
      const edge = (side < 0 ? left : right).get(g);
      if (edge !== undefined) dx = side < 0 ? Math.min(dx, edge - BLOCK_GAP - b) : Math.max(dx, edge + BLOCK_GAP - a);
    }
    if (!Number.isFinite(dx)) dx = 0;
    const cost = links
      .get(i)!
      .reduce((acc, m) => acc + Math.abs(part.unionPointX(globalParent.get(m)!.id) + dx - main.personX(m)), 0);
    return { dx, cost };
  };
  const todo = new Set(parts.keys());
  while (todo.size) {
    let best: { i: number; side: -1 | 1; dx: number; cost: number } | undefined;
    for (const i of todo)
      for (const side of [-1, 1] as const) {
        const f = fit(i, side);
        if (!best || f.cost < best.cost) best = { i, side, ...f };
      }
    const { i, side, dx } = best!;
    for (const [g, [a, b]] of parts.get(i)!.extents)
      if (side < 0) left.set(g, Math.min(left.get(g) ?? Infinity, a + dx));
      else right.set(g, Math.max(right.get(g) ?? -Infinity, b + dx));
    placed.push({ part: parts.get(i)!, dx, prefix: `i${placed.length}-` });
    todo.delete(i);
  }

  // ---------- ninguém sozinho na linha, se der (na árvore toda, ilhas incluídas) ----------
  // Quem fica com mais de 300 px vazios dos dois lados, ou na ponta da linha a mais de 300 px do vizinho,
  // encosta-se ao vizinho mais perto (de qualquer parte), se continuar perto da família (`canShift`):
  // o casal Mahomed Issá e Mariamo encosta à Farida Mussa, a Fátima e o Muhammad ao Abdul Cadre e à
  // Rossana (de uma ilha). Os antepassados do topo e os netos sozinhos em baixo que estão longe demais ficam.
  const all = placed.flatMap(({ part, dx }) => part.units().map((u) => ({ ...u, x: u.x + dx })));
  for (const g of new Set(all.map((u) => u.gen))) {
    const row = all.filter((u) => u.gen === g).sort((a, b) => a.x - b.x);
    row.forEach((u, k) => {
      const gL = k ? u.x - (row[k - 1].x + row[k - 1].w) : Infinity;
      const gR = k < row.length - 1 ? row[k + 1].x - (u.x + u.w) : Infinity;
      if (Math.min(gL, gR) <= 300 || !Number.isFinite(Math.min(gL, gR))) return;
      const d = gL <= gR ? BLOCK_GAP - gL : gR - BLOCK_GAP;
      if (!u.canShift(d)) return;
      u.shift(d);
      u.x += d;
    });
  }

  // ---------- posições verticais: cada linha tem a altura da sua unidade mais alta (em todas as partes) ----------
  const heights = new Map<number, number>();
  for (const { part } of placed) for (const [g, h] of part.rowHeights) heights.set(g, Math.max(heights.get(g) ?? 0, h));
  const gens = [...heights.keys()].sort((a, b) => a - b);
  const rowY = new Map<number, number>();
  gens.forEach((g, k) => rowY.set(g, k === 0 ? 0 : rowY.get(gens[k - 1])! + Math.max(PERSON_H, heights.get(gens[k - 1])!) + ROW_GAP));

  const out: LayoutResult = {
    persons: new Map(),
    unions: new Map(),
    busY: new Map(),
    frames: [],
    verticalUnions: new Set(),
    sideUnions: new Set(),
    unionFloor: new Map(),
    stacked: new Map(),
    missing: [],
  };
  for (const { part, dx, prefix } of placed) part.render(out, dx, rowY, prefix);
  out.missing = missing.filter((m) => out.persons.has(m.id));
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
    // a linha horizontal passa abaixo do ponto e abaixo da moldura do casal
    const top = Math.max(pos.y + UNION_SIZE + 6, out.unionFloor.get(u.id) ?? -Infinity);
    const bus = { id: u.id, from: Math.min(...xs), to: Math.max(...xs), top, bottom: childTop - 10, lane: 0 };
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

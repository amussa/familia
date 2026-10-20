import { fullName, type Gender, type TreeGraph } from "@familia/shared";

/** Passo de uma pessoa para a seguinte: a seguinte é pai/mãe, filho/a, irmão/ã ou cônjuge da anterior. */
export type Move = "parent" | "child" | "sibling" | "spouse";
export interface Step {
  from: string;
  to: string;
  move: Move;
  /** casal por onde passa o passo */
  unionId: string;
}

/**
 * Quem liga as duas pessoas: antepassados em comum de `between` (ou, sem pais conhecidos, os irmãos
 * por onde passa o caminho) ou um casamento.
 */
export type Connector =
  | { kind: "ancestors" | "siblings"; ids: string[]; between: [string, string] }
  | { kind: "marriage"; ids: string[] };

export interface Kinship {
  a: string;
  b: string;
  steps: Step[];
  /** o que B é de A ("primo") */
  bToA: string;
  /** a mesma ligação uma geração acima: "O pai de Rui é primo directo da mãe de Ana." */
  hint: string | null;
  /** "Ana é filha de Carlos, que é irmão de Rosa, que é mãe de Pedro." */
  story: string;
  connectors: Connector[];
  /** grau de parentesco (só para parentes de sangue) */
  degree: number | null;
  marriages: number;
}

// ---------- caminho mais curto ----------

type Adj = { to: string; move: Move; unionId: string };

function adjacency(graph: TreeGraph) {
  const adj = new Map<string, Adj[]>();
  const add = (from: string, to: string, move: Move, unionId: string) => {
    if (!adj.has(from)) adj.set(from, []);
    adj.get(from)!.push({ to, move, unionId });
  };
  for (const u of graph.unions) {
    const partners = [u.partnerA, u.partnerB].filter((p): p is string => !!p);
    for (const p of partners)
      for (const c of u.children) {
        add(p, c, "child", u.id);
        add(c, p, "parent", u.id);
      }
    if (partners.length === 2) {
      add(partners[0], partners[1], "spouse", u.id);
      add(partners[1], partners[0], "spouse", u.id);
    }
    for (const c1 of u.children) for (const c2 of u.children) if (c1 !== c2) add(c1, c2, "sibling", u.id);
  }
  return adj;
}

// irmão conta como subir e descer uma geração; entre caminhos iguais, o de menos casamentos e menos passos
const cost = (m: Move) => (m === "sibling" ? 2 : 1) * 10_000 + (m === "spouse" ? 100 : 0) + 1;

/**
 * Caminho mais curto entre duas pessoas. `bloodOnly`: sem casamentos e só a subir até aos antepassados
 * em comum e depois a descer (descer até um filho e subir para o outro pai/mãe dele não é sangue).
 */
export function findPath(graph: TreeGraph, a: string, b: string, bloodOnly = false): Step[] | null {
  const adj = adjacency(graph);
  // estado = fase + pessoa; fase "d": já começou a descer (só conta em bloodOnly)
  const start = `u${a}`;
  const dist = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, { state: string; step: Step }>();
  const done = new Set<string>();
  const open = new Set([start]);
  let end: string | null = null;
  while (open.size) {
    let cur = "";
    for (const s of open) if (!cur || dist.get(s)! < dist.get(cur)!) cur = s;
    open.delete(cur);
    const id = cur.slice(1);
    if (id === b) {
      end = cur;
      break;
    }
    done.add(cur);
    for (const e of adj.get(id) ?? []) {
      if (bloodOnly && (e.move === "spouse" || (cur[0] === "d" && e.move !== "child"))) continue;
      const next = (bloodOnly && e.move !== "parent" ? "d" : cur[0]) + e.to;
      if (done.has(next)) continue;
      const d = dist.get(cur)! + cost(e.move);
      if (d < (dist.get(next) ?? Infinity)) {
        dist.set(next, d);
        prev.set(next, { state: cur, step: { from: id, to: e.to, move: e.move, unionId: e.unionId } });
        open.add(next);
      }
    }
  }
  if (a === b || !end) return null;
  const steps: Step[] = [];
  for (let s = end; s !== start; s = prev.get(s)!.state) steps.unshift(prev.get(s)!.step);
  return steps;
}

// ---------- nomes do parentesco ----------

/** [masculino, feminino, sem género] */
type W = [string, string, string];
const pick = (w: W, g: Gender) => (g === "male" ? w[0] : g === "female" ? w[1] : w[2]);
const da = (g: Gender) => (g === "female" ? "da" : g === "male" ? "do" : "do/a");
const ending = (stem: string): W => [`${stem}o`, `${stem}a`, `${stem}o/a`];

const ANCESTOR: W[] = [
  ["", "", ""],
  ["pai", "mãe", "pai ou mãe"],
  ["avô", "avó", "avô/avó"],
  ["bisavô", "bisavó", "bisavô/avó"],
  ["trisavô", "trisavó", "trisavô/avó"],
  ["tetravô", "tetravó", "tetravô/avó"],
];
const DESCENDANT: W[] = ["", "filh", "net", "bisnet", "trinet", "tetranet"].map(ending);

const MOVE_WORD: Record<Move, W> = {
  parent: ANCESTOR[1],
  child: DESCENDANT[1],
  sibling: ["irmão", "irmã", "irmão/ã"],
  spouse: ["marido", "mulher", "cônjuge"],
};
/** O que a pessoa `to` é de `from` num passo. */
export const moveWord = (m: Move, g: Gender) => pick(MOVE_WORD[m], g);
// o inverso: o que `from` é de `to`
const inverse: Record<Move, Move> = { parent: "child", child: "parent", sibling: "sibling", spouse: "spouse" };

function cousin(n: number, g: Gender) {
  const w = ending("prim");
  return n === 2 ? pick(w, g) : `${pick(w, g)} em ${n - 1}.º grau`;
}

/** Troço sem casamentos: sobe `up` gerações a partir da primeira pessoa e desce `down` até à última. */
interface Segment {
  steps: Step[];
  up: number;
  down: number;
  /** sobe e desce por um só pai/mãe em comum (meios-irmãos) */
  half: boolean;
  /** só sobe e depois só desce; senão não tem nome simples */
  ok: boolean;
}

function segment(steps: Step[]): Segment {
  let up = 0;
  let down = 0;
  let ok = true;
  for (const s of steps) {
    if (s.move !== "child" && down) ok = false;
    if (s.move === "parent" || s.move === "sibling") up++;
    if (s.move === "child" || s.move === "sibling") down++;
  }
  const half = !steps.some((s) => s.move === "sibling") && up > 0 && down > 0;
  return { steps, up, down, half, ok };
}

/** O que a última pessoa do troço é da primeira, ou null se não houver nome. */
function bloodWord(seg: Segment, gender: (id: string) => Gender, first: string): string | null {
  const { up, down, steps } = seg;
  const last = steps.length ? steps[steps.length - 1].to : first;
  const g = gender(last);
  if (!seg.ok) return null;
  if (up === 0 && down === 0) return null;
  if (down === 0) return up < ANCESTOR.length ? pick(ANCESTOR[up], g) : `antepassad${g === "female" ? "a" : "o"} (${up} gerações acima)`;
  if (up === 0) return down < DESCENDANT.length ? pick(DESCENDANT[down], g) : `descendente (${down} gerações abaixo)`;
  if (up === 1 && down === 1) return seg.half ? pick(["meio-irmão", "meia-irmã", "meio-irmão/ã"], g) : pick(MOVE_WORD.sibling, g);
  if (down === 1) {
    const n = up - 1;
    if (n === 1) return pick(ending("ti"), g);
    if (n < ANCESTOR.length) return pick([`tio-${ANCESTOR[n][0]}`, `tia-${ANCESTOR[n][1]}`, `tio/a-${ANCESTOR[n][0]}`], g);
    return null;
  }
  if (up === 1) {
    const n = down - 1;
    if (n === 1) return pick(ending("sobrinh"), g);
    if (n < DESCENDANT.length) return pick([`sobrinho-${DESCENDANT[n][0]}`, `sobrinha-${DESCENDANT[n][1]}`, `sobrinho/a-${DESCENDANT[n][0]}`], g);
    return null;
  }
  if (up === down) return cousin(up, g);
  // gerações diferentes: filho/a de um primo, ou primo/a de um dos pais/avós
  const personAt = (k: number) => (k === 0 ? first : steps[k - 1].to);
  // posição no caminho depois de subir (ou descer) `target` gerações (irmão conta como subir e descer)
  const indexAfter = (target: number, side: "up" | "down") => {
    let u = 0;
    let d = 0;
    for (let k = 0; k < steps.length; k++) {
      const m = steps[k].move;
      if (m === "parent" || m === "sibling") u++;
      if (m === "child" || m === "sibling") d++;
      if ((side === "up" ? u : d) === target) return k + 1;
    }
    return steps.length;
  };
  if (down > up) {
    const extra = down - up;
    if (extra >= DESCENDANT.length) return null;
    const c = personAt(indexAfter(up, "down"));
    return `${pick(DESCENDANT[extra], g)} ${da(gender(c))} ${cousin(up, gender(c))}`;
  }
  const extra = up - down;
  if (extra >= ANCESTOR.length) return null;
  const anc = personAt(indexAfter(extra, "up"));
  return `${cousin(down, g)} ${da(gender(anc))} ${pick(ANCESTOR[extra], gender(anc))}`;
}

const SPOUSE_RELATIVE: Record<string, W> = {
  "1,0": ["sogro", "sogra", "sogro/a"],
  "0,1": ending("entead"),
  "1,1": ending("cunhad"),
  "1,2": ["sobrinho (por casamento)", "sobrinha (por casamento)", "sobrinho/a (por casamento)"],
};
const RELATIVE_SPOUSE: Record<string, W> = {
  "1,0": ["padrasto", "madrasta", "padrasto ou madrasta"],
  "0,1": ["genro", "nora", "genro ou nora"],
  "1,1": ending("cunhad"),
  "2,1": ["tio (por casamento)", "tia (por casamento)", "tio/a (por casamento)"],
};

/** O que `steps[last].to` é de `first`. */
function describeWord(steps: Step[], first: string, gender: (id: string) => Gender): string {
  // troços entre casamentos
  const segs: Segment[] = [];
  const spouses: Step[] = [];
  let cur: Step[] = [];
  for (const s of steps) {
    if (s.move === "spouse") {
      segs.push(segment(cur));
      spouses.push(s);
      cur = [];
    } else cur.push(s);
  }
  segs.push(segment(cur));
  const last = steps[steps.length - 1].to;
  const g = gender(last);
  const key = (s: Segment) => (s.ok ? `${s.up},${s.down}` : "?");
  const empty = (s: Segment) => s.ok && s.up === 0 && s.down === 0;

  if (!spouses.length) return bloodWord(segs[0], gender, first) ?? "parente";

  if (spouses.length === 1) {
    const [s0, s1] = segs;
    const sp = spouses[0];
    if (empty(s0) && empty(s1)) return pick(MOVE_WORD.spouse, g);
    if (empty(s0)) {
      // familiar do cônjuge
      const named = SPOUSE_RELATIVE[key(s1)];
      if (named) return pick(named, g);
      const w = bloodWord(s1, gender, sp.to);
      if (w) return `${w} ${da(gender(sp.to))} ${moveWord("spouse", gender(sp.to))}`;
    } else if (empty(s1)) {
      // cônjuge de um familiar
      const named = RELATIVE_SPOUSE[key(s0)];
      if (named) return pick(named, g);
      const w = bloodWord(s0, gender, first);
      if (w) return `${moveWord("spouse", g)} ${da(gender(sp.from))} ${w}`;
    } else if (key(s0) === "0,1" && key(s1) === "1,0") {
      return pick(ending("consogr"), g);
    }
  }
  if (spouses.length === 2 && empty(segs[0]) && key(segs[1]) === "1,1" && empty(segs[2])) return pick(ending("concunhad"), g);
  return "família por casamento";
}

const parentRef = (g: Gender, of = false) =>
  g === "female" ? `${of ? "da" : "a"} mãe` : g === "male" ? `${of ? "do" : "o"} pai` : `${of ? "do" : "o"} pai/mãe`;

/**
 * Parentes de sangue, explicados uma geração acima: o que o pai/mãe de B é do pai/mãe de A
 * ("O pai de Rui é primo directo da mãe de Ana."), ou só de um dos lados ("Rui é irmão da mãe de Ana.").
 * Pais, filhos e irmãos não precisam de explicação.
 */
function hintFor(steps: Step[], a: string, b: string, gender: (id: string) => Gender, name: (id: string) => string): string | null {
  const seg = segment(steps);
  if (!seg.ok || (seg.up < 2 && seg.down < 2)) return null;
  // com duas ou mais gerações de um lado, o primeiro passo desse lado é para o pai/mãe
  const fromA = seg.up >= 2;
  const fromB = seg.down >= 2;
  const sub = steps.slice(fromA ? 1 : 0, fromB ? -1 : undefined);
  const pa = fromA ? steps[0].to : a;
  const pb = fromB ? steps[steps.length - 1].from : b;
  let rel = bloodWord(segment(sub), gender, pa);
  if (!rel) return null;
  if (rel === cousin(2, gender(pb))) rel += gender(pb) === "female" ? " directa" : " directo";
  const subject = fromB ? `${parentRef(gender(pb))} de ${name(b)}` : name(b);
  const object = fromA ? `${parentRef(gender(pa), true)} de ${name(a)}` : `de ${name(a)}`;
  return `${subject[0].toUpperCase()}${subject.slice(1)} é ${rel} ${object}.`;
}

/** Parentesco entre A e B pelo caminho mais curto (ou só de sangue). */
export function kinship(graph: TreeGraph, a: string, b: string, bloodOnly = false): Kinship | null {
  const steps = findPath(graph, a, b, bloodOnly);
  if (!steps) return null;
  const byId = new Map(graph.persons.map((p) => [p.id, p]));
  const gender = (id: string) => byId.get(id)?.gender ?? "unknown";
  const name = (id: string) => fullName(byId.get(id) ?? { firstName: "?" });

  const story =
    steps.map((s, i) => `${i === 0 ? name(s.from) : "que"} é ${moveWord(inverse[s.move], gender(s.from))} de ${name(s.to)}`).join(", ") + ".";

  const connectors: Connector[] = [];
  const unionOf = new Map(graph.unions.map((u) => [u.id, u]));
  let blood: Step[] = [];
  const closeSegment = () => {
    const seg = segment(blood);
    if (seg.ok && seg.up && seg.down) {
      const between: [string, string] = [blood[0].from, blood[blood.length - 1].to];
      const sib = blood.find((s) => s.move === "sibling");
      if (sib) {
        const u = unionOf.get(sib.unionId);
        const parents = [u?.partnerA, u?.partnerB].filter((p): p is string => !!p);
        connectors.push({ kind: parents.length ? "ancestors" : "siblings", ids: parents.length ? parents : [sib.from, sib.to], between });
      } else {
        // sobe por um pai/mãe e desce por outra união: só essa pessoa em comum
        const turn = blood.findIndex((s) => s.move === "child");
        connectors.push({ kind: "ancestors", ids: [blood[turn].from], between });
      }
    }
    blood = [];
  };
  for (const s of steps) {
    if (s.move === "spouse") {
      closeSegment();
      connectors.push({ kind: "marriage", ids: [s.from, s.to] });
    } else blood.push(s);
  }
  closeSegment();

  const marriages = steps.filter((s) => s.move === "spouse").length;
  const seg = segment(steps);
  return {
    a,
    b,
    steps,
    bToA: describeWord(steps, a, gender),
    hint: marriages ? null : hintFor(steps, a, b, gender, name),
    story,
    connectors,
    degree: marriages ? null : seg.up + seg.down,
    marriages,
  };
}

export const pathPersons = (k: Pick<Kinship, "a" | "steps">) => [k.a, ...k.steps.map((s) => s.to)];

/**
 * O que fica em destaque na árvore: as pessoas e casais do caminho, as linhas por onde passa
 * (cônjuge → casal, casal → filho) e, entre irmãos, os pais em comum.
 */
export function pathHighlight(graph: TreeGraph, k: Pick<Kinship, "a" | "steps">) {
  const unionOf = new Map(graph.unions.map((u) => [u.id, u]));
  const persons = new Set(pathPersons(k));
  const unions = new Set<string>();
  const edges = new Set<string>();
  for (const s of k.steps) {
    const u = s.unionId;
    unions.add(u);
    if (s.move === "parent") edges.add(`${s.to}>${u}`).add(`${u}>${s.from}`);
    if (s.move === "child") edges.add(`${s.from}>${u}`).add(`${u}>${s.to}`);
    if (s.move === "spouse") edges.add(`${s.from}>${u}`).add(`${s.to}>${u}`);
    if (s.move === "sibling") {
      edges.add(`${u}>${s.from}`).add(`${u}>${s.to}`);
      for (const p of [unionOf.get(u)?.partnerA, unionOf.get(u)?.partnerB])
        if (p) {
          persons.add(p);
          edges.add(`${p}>${u}`);
        }
    }
  }
  return { persons, unions, edges };
}

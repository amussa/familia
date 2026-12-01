/**
 * O livro da família como dados: capítulos por geração (famílias dentro de cada geração, pela ordem
 * do mapa), cronologia, lugares e índice. O modelo Typst (template.ts) só desenha o que vem daqui.
 * Tudo o que é dado (datas, locais, relações, factos) sai da árvore; a IA só escreve o texto corrido.
 */
import { FACT_KINDS, FACT_LABELS, fullName, nameWithNickname, type Person, type PersonFact, type TreeGraph, type Union } from "@familia/shared";
import { generations } from "@familia/shared/generations";

export const EVENT_KINDS = ["casamento", "divorcio", "mudanca", "trabalho", "estudos", "nascimento", "falecimento", "outro"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** Acontecimento com data tirado das notas/factos pela IA (para a cronologia e os lugares). */
export interface StoryEvent {
  year: number;
  month: number | null;
  day: number | null;
  approximate: boolean;
  kind: EventKind;
  /** a outra pessoa (ex.: com quem casou), id da árvore */
  with: string | null;
  place: string | null;
  text: string;
}

export interface PersonText {
  story: string;
  events: StoryEvent[];
}

// ---------- o que o modelo Typst recebe ----------

interface Ref {
  id: string;
  name: string;
}
interface Entry {
  id: string;
  name: string;
  lifespan: string;
  photo: string | null;
  sentences: string[];
  parentsWord: string;
  parents: Ref[];
  /** "Casou com" / "Casou também com"; childrenWord: "com quem teve dois filhos:" / "Teve uma filha:" */
  unions: { partnerWord: string; partner: Ref | null; childrenWord: string; children: Ref[]; childrenGroup: string | null }[];
  story: string[];
  facts: { label: string; items: string[] }[];
  notes: string[];
}
interface Group {
  label: string | null;
  heading: string | null;
  entries: Entry[];
}
interface Chapter {
  title: string;
  groups: Group[];
}
interface ChronoItem {
  when: string;
  text: string;
  ref: Ref | null;
}
/** acontecimentos da mesma data juntos, com a data uma só vez */
interface ChronoDay {
  when: string;
  items: { text: string; ref: Ref | null }[];
}
interface Place {
  name: string;
  lines: { verb: string; people: Ref[] }[];
}
interface IndexItem {
  name: string;
  id: string;
  /** alcunha: remete para o nome */
  see: string | null;
  /** primeira entrada de cada letra */
  letter: string | null;
}
export interface BookData {
  title: string;
  edition: string;
  stats: string;
  chapters: Chapter[];
  chronology: { decade: string; days: ChronoDay[] }[];
  places: Place[];
  index: IndexItem[];
}

// ---------- datas ----------

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "1938-03-12" → "12 de março de 1938"; "1938-03" → "março de 1938"; "1938" → "1938". */
export function longDate(stored: string) {
  const [y, m, d] = stored.split("-").map(Number);
  if (d) return `${d} de ${MONTHS[m - 1]} de ${y}`;
  if (m) return `${MONTHS[m - 1]} de ${y}`;
  return String(y);
}

/** "nasceu a 12 de março de 1938" / "nasceu em março de 1938" / "nasceu em 1938" */
const onDate = (stored: string) => (stored.split("-").length === 3 ? `a ${longDate(stored)}` : `em ${longDate(stored)}`);

/** "Nasceu a 12 de março de 1938, em Inhambane, e faleceu em 2001." — nascimento e falecimento numa frase só. */
function lifeSentence(p: Person) {
  const part = (verb: string, date: string | null, place: string | null) =>
    date || place ? `${verb} ${[date && onDate(date), place && inPlace(place)].filter(Boolean).join(", ")}` : null;
  const born = part("nasceu", p.birthDate, p.birthPlace);
  const died = part("faleceu", p.deathDate, p.deathPlace);
  const s = born && died ? `${born}${born.includes(",") ? "," : ""} e ${died}` : born ?? died;
  return s ? `${s[0].toUpperCase()}${s.slice(1)}.` : null;
}

const sortKey = (y: number, m?: number | null, d?: number | null) => y * 10000 + (m ?? 0) * 100 + (d ?? 0);
const storedKey = (stored: string) => {
  const [y, m, d] = stored.split("-").map(Number);
  return sortKey(y, m, d);
};

const ORDINAL = ["Primeira", "Segunda", "Terceira", "Quarta", "Quinta", "Sexta", "Sétima", "Oitava", "Nona", "Décima"];
const generationTitle = (i: number) => (i < ORDINAL.length ? `${ORDINAL[i]} geração` : `Geração ${i + 1}`);

/** Chave para juntar o mesmo lugar escrito de formas ligeiramente diferentes ("Beira", "beira", "na Beira"). */
const placeKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^(na|no|em|nas|nos)\s+/, "")
    .replace(/[.\s]+$/g, "")
    .trim();

/** Lugares que pedem artigo ("na Beira", "na Índia"); os outros ficam com "em" ("em Maputo", "em Portugal"). */
const WITH_ARTICLE = new Set(
  ["Beira", "Matola", "Zambézia", "Namaacha", "Manhiça", "Macia", "Ilha de Moçambique", "Índia", "África do Sul", "Tanzânia", "Zâmbia",
    "Suazilândia", "Rodésia", "Alemanha", "França", "Inglaterra", "Itália", "Suíça", "Holanda", "Bélgica", "Suécia", "Arábia Saudita"].map(placeKey),
);
/** "em Maputo", "na Beira"; quem já escreveu "na …"/"no …" fica como escreveu. */
const inPlace = (place: string) => (/^(na|no|nas|nos|em)\s/i.test(place) ? place : WITH_ARTICLE.has(placeKey(place)) ? `na ${place}` : `em ${place}`);

const collator = new Intl.Collator("pt", { sensitivity: "base" });

export function buildBookData(opts: {
  treeName: string;
  graph: Pick<TreeGraph, "persons" | "unions">;
  facts: PersonFact[];
  rootPersonId: string | null;
  texts: Map<string, PersonText>;
  photos: Map<string, string>;
  /** dia da edição, AAAA-MM-DD */
  day: string;
}): BookData {
  const { graph, facts, texts, photos } = opts;
  const persons = graph.persons;
  const byId = new Map(persons.map((p) => [p.id, p]));
  const unions = birthOrder(persons, graph.unions);
  const gen = generations(persons, unions);
  const parentUnion = new Map<string, Union>();
  for (const u of unions) for (const c of u.children) parentUnion.set(c, u);
  const unionsOf = (id: string) => unions.filter((u) => u.partnerA === id || u.partnerB === id);
  const partnerIn = (u: Union, id: string) => (u.partnerA === id ? u.partnerB : u.partnerA);
  const parentsOf = (id: string) => {
    const u = parentUnion.get(id);
    return u ? [u.partnerA, u.partnerB].filter((x): x is string => !!x) : [];
  };
  const ref = (id: string): Ref => ({ id, name: fullName(byId.get(id)!) });

  // ---------- ordem: do antepassado mais antigo para baixo, primeiro o ramo da pessoa principal ----------
  const dist = distances(persons, unions, opts.rootPersonId);
  const minGen = Math.min(...persons.map((p) => gen.get(p.id) ?? 0));
  const order = new Map<string, number>();
  const visit = (id: string) => {
    if (order.has(id)) return;
    order.set(id, order.size);
    for (const u of unionsOf(id)) {
      const other = partnerIn(u, id);
      if (other) visit(other);
      u.children.forEach(visit);
    }
  };
  const seq = new Map(persons.map((p, i) => [p.id, i]));
  [...persons]
    .filter((p) => !parentsOf(p.id).length)
    .sort((a, b) => (gen.get(a.id)! - gen.get(b.id)!) || (dist.get(a.id) ?? 1e9) - (dist.get(b.id) ?? 1e9) || seq.get(a.id)! - seq.get(b.id)!)
    .forEach((p) => visit(p.id));
  persons.forEach((p) => visit(p.id));

  // ---------- grupos: filhos do mesmo casal; quem casou para a família fica logo a seguir ao cônjuge ----------
  const groupOf = new Map<string, string>();
  for (const p of persons) {
    const u = parentUnion.get(p.id);
    if (u && [u.partnerA, u.partnerB].some(Boolean)) groupOf.set(p.id, `u:${u.id}:${gen.get(p.id)}`);
  }
  // sem pais na árvore: vai para o grupo do primeiro cônjuge da mesma geração que tenha grupo
  const after = new Map<string, string>();
  for (const p of [...persons].sort((a, b) => order.get(a.id)! - order.get(b.id)!)) {
    if (groupOf.has(p.id)) continue;
    const partner = unionsOf(p.id)
      .map((u) => partnerIn(u, p.id))
      .find((o): o is string => !!o && groupOf.has(o) && gen.get(o) === gen.get(p.id));
    if (partner) {
      groupOf.set(p.id, groupOf.get(partner)!);
      after.set(p.id, partner);
    } else groupOf.set(p.id, `s:${p.id}`);
  }
  // casais sem pais nenhum (ex.: os mais antigos) ficam juntos
  for (const p of persons) {
    const g = groupOf.get(p.id)!;
    if (!g.startsWith("s:")) continue;
    const partner = unionsOf(p.id)
      .map((u) => partnerIn(u, p.id))
      .find((o): o is string => !!o && groupOf.get(o)!.startsWith("s:") && gen.get(o) === gen.get(p.id) && order.get(o)! < order.get(p.id)!);
    if (partner) {
      groupOf.set(p.id, groupOf.get(partner)!);
      after.set(p.id, partner);
    }
  }

  // filhos de cada casal todos no mesmo grupo: a lista de filhos aponta para o grupo, não para cada um
  const childrenGroup = new Map<string, string>();
  for (const u of unions) {
    const gs = new Set(u.children.map((c) => groupOf.get(c)));
    if (u.children.length && gs.size === 1 && [u.partnerA, u.partnerB].some(Boolean)) childrenGroup.set(u.id, [...gs][0]!);
  }

  const entry = (p: Person): Entry => {
    const t = texts.get(p.id);
    const own = facts.filter((f) => f.personId === p.id);
    const word = p.gender === "female" ? "Filha de" : p.gender === "male" ? "Filho de" : "Filho(a) de";
    return {
      id: p.id,
      name: nameWithNickname(p),
      lifespan: lifespan(p),
      photo: photos.get(p.id) ?? null,
      sentences: [lifeSentence(p)].filter((s): s is string => !!s),
      parentsWord: word,
      parents: parentsOf(p.id).map(ref),
      // filhos ligados só a esta pessoa (sem o outro progenitor) ficam numa linha só, mesmo vindos de várias ligações
      unions: [
        ...unionsOf(p.id).filter((u) => partnerIn(u, p.id)),
        ...(() => {
          const single = unionsOf(p.id).filter((u) => !partnerIn(u, p.id));
          return single.length > 1 ? [{ ...single[0], id: "", children: single.flatMap((u) => u.children) }] : single;
        })(),
      ].map((u, i) => {
        const other = partnerIn(u, p.id);
        const kids = u.children.map((c) => byId.get(c)!);
        return {
          partnerWord: i === 0 ? "Casou com" : "Casou também com",
          partner: other ? ref(other) : null,
          childrenWord: other ? `com quem teve ${kidsCount(kids)}:` : `Teve ${kidsCount(kids)}:`,
          children: u.children.map(ref),
          childrenGroup: childrenGroup.has(u.id) ? groupLabel(childrenGroup.get(u.id)!) : null,
        };
      }),
      // com texto da IA, os factos e as notas já estão nele; sem IA aparecem tal como foram registados
      story: t ? t.story.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean) : [],
      facts: t
        ? []
        : FACT_KINDS.map((k) => ({
            label: FACT_LABELS[k],
            items: own.filter((f) => f.kind === k).map((f) => {
              const extra = [f.period, f.place].filter((x): x is string => !!x && !f.text.toLowerCase().includes(x.toLowerCase()));
              return [f.text, extra.join(", ")].filter(Boolean).join(" — ");
            }),
          })).filter((g) => g.items.length),
      notes: t ? [] : (p.notes ?? "").split(/\n+/).map((s) => s.trim()).filter(Boolean),
    };
  };

  // ---------- capítulos ----------
  const groupKeys = [...new Set(persons.map((p) => groupOf.get(p.id)!))];
  const members = new Map<string, Person[]>(groupKeys.map((g) => [g, []]));
  for (const p of persons) members.get(groupOf.get(p.id)!)!.push(p);
  const groupGen = (g: string) => gen.get(members.get(g)![0].id)!;
  const groupFirst = (g: string) => Math.min(...members.get(g)!.map((p) => order.get(p.id)!));

  const chapters: Chapter[] = [];
  const gens = [...new Set(groupKeys.map(groupGen))].sort((a, b) => a - b);
  for (const g of gens) {
    const groups = groupKeys.filter((k) => groupGen(k) === g).sort((a, b) => groupFirst(a) - groupFirst(b));
    chapters.push({
      title: generationTitle(g - minGen),
      groups: groups.map((k) => {
        const list = members.get(k)!;
        // irmãos pela ordem de nascimento (como no mapa); cada um seguido de quem casou com ele/ela
        const main = list.filter((p) => !after.has(p.id));
        const sib = k.startsWith("u:") ? unions.find((u) => u.id === k.split(":")[1])!.children : [];
        main.sort((a, b) => (sib.indexOf(a.id) - sib.indexOf(b.id)) || order.get(a.id)! - order.get(b.id)!);
        const ordered: Person[] = [];
        const place = (p: Person) => {
          ordered.push(p);
          list.filter((x) => after.get(x.id) === p.id).sort((a, b) => order.get(a.id)! - order.get(b.id)!).forEach(place);
        };
        main.forEach(place);
        let heading: string | null = null;
        if (k.startsWith("u:")) {
          const u = unions.find((x) => x.id === k.split(":")[1])!;
          const ps = [u.partnerA, u.partnerB].filter((x): x is string => !!x).map((id) => fullName(byId.get(id)!));
          heading = `${childWord(main)} de ${ps.join(" e ")}`;
        }
        return { label: heading ? groupLabel(k) : null, heading, entries: ordered.map(entry) };
      }),
    });
  }

  // ---------- cronologia ----------
  const items: (ChronoItem & { key: number })[] = [];
  for (const p of persons) {
    if (p.birthDate)
      items.push({ key: storedKey(p.birthDate), when: longDate(p.birthDate), text: `Nasce ${fullName(p)}${p.birthPlace ? `, ${inPlace(p.birthPlace)}` : ""}.`, ref: ref(p.id) });
    if (p.deathDate)
      items.push({ key: storedKey(p.deathDate), when: longDate(p.deathDate), text: `Falece ${fullName(p)}${p.deathPlace ? `, ${inPlace(p.deathPlace)}` : ""}.`, ref: ref(p.id) });
  }
  // o mesmo casamento/divórcio contado nas notas dos dois cônjuges só entra uma vez (mesmo que as datas
  // registadas não coincidam: o texto de cada um já conta as duas versões)
  const seen = new Set<string>();
  for (const [pid, t] of texts) {
    const p = byId.get(pid);
    if (!p) continue;
    for (const e of t.events) {
      if (e.kind === "nascimento" && p.birthDate) continue;
      if (e.kind === "falecimento" && p.deathDate) continue;
      if (e.with && (e.kind === "casamento" || e.kind === "divorcio")) {
        const k = `${e.kind}:${[pid, e.with].sort().join(":")}`;
        if (seen.has(k)) continue;
        seen.add(k);
      }
      const stored = [e.year, e.month && String(e.month).padStart(2, "0"), e.month && e.day && String(e.day).padStart(2, "0")].filter(Boolean).join("-");
      items.push({ key: sortKey(e.year, e.month, e.day), when: `${e.approximate ? "c. " : ""}${longDate(stored)}`, text: e.text, ref: ref(pid) });
    }
  }
  items.sort((a, b) => a.key - b.key || collator.compare(a.text, b.text));
  const decades = new Map<number, ChronoDay[]>();
  for (const { key, when, ...it } of items) {
    const d = Math.floor(key / 100000) * 10;
    const days = decades.get(d) ?? [];
    const last = days.at(-1);
    if (last?.when === when) last.items.push(it);
    else days.push({ when, items: [it] });
    decades.set(d, days);
  }

  // ---------- lugares ----------
  const VERBS = ["Nasceram aqui", "Viveram aqui", "Trabalharam aqui", "Estudaram aqui", "Casaram aqui", "Faleceram aqui"] as const;
  const placeMap = new Map<string, { names: Map<string, number>; byVerb: Map<string, Set<string>> }>();
  const addPlace = (name: string | null | undefined, verb: (typeof VERBS)[number], pid: string) => {
    const n = name?.trim();
    if (!n) return;
    const k = placeKey(n);
    if (!k) return;
    const pl = placeMap.get(k) ?? { names: new Map(), byVerb: new Map() };
    pl.names.set(n, (pl.names.get(n) ?? 0) + 1);
    pl.byVerb.set(verb, (pl.byVerb.get(verb) ?? new Set()).add(pid));
    placeMap.set(k, pl);
  };
  for (const p of persons) {
    addPlace(p.birthPlace, "Nasceram aqui", p.id);
    addPlace(p.deathPlace, "Faleceram aqui", p.id);
  }
  for (const f of facts) {
    if (!byId.has(f.personId)) continue;
    if (f.kind === "residence") addPlace(f.place, "Viveram aqui", f.personId);
    if (f.kind === "occupation") addPlace(f.place, "Trabalharam aqui", f.personId);
    if (f.kind === "education") addPlace(f.place, "Estudaram aqui", f.personId);
  }
  const eventVerb: Partial<Record<EventKind, (typeof VERBS)[number]>> = {
    casamento: "Casaram aqui",
    mudanca: "Viveram aqui",
    trabalho: "Trabalharam aqui",
    estudos: "Estudaram aqui",
  };
  for (const [pid, t] of texts) {
    if (!byId.has(pid)) continue;
    for (const e of t.events) {
      const verb = eventVerb[e.kind];
      if (!verb) continue;
      addPlace(e.place, verb, pid);
      if (e.with && byId.has(e.with) && e.kind === "casamento") addPlace(e.place, verb, e.with);
    }
  }
  const byName = (a: Ref, b: Ref) => collator.compare(a.name, b.name);
  const places: Place[] = [...placeMap.values()]
    .map((pl) => ({
      // a forma mais usada do nome
      name: [...pl.names].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]))[0][0],
      lines: VERBS.filter((v) => pl.byVerb.has(v)).map((verb) => ({ verb, people: [...pl.byVerb.get(verb)!].map(ref).sort(byName) })),
    }))
    .sort((a, b) => collator.compare(a.name, b.name));

  // ---------- índice ----------
  const index: IndexItem[] = persons.map((p) => ({ name: fullName(p), id: p.id, see: null, letter: null }));
  for (const p of persons) if (p.nickname) index.push({ name: p.nickname, id: p.id, see: fullName(p), letter: null });
  index.sort((a, b) => collator.compare(a.name, b.name));
  const initial = (s: string) => s.normalize("NFD").charAt(0).toUpperCase();
  index.forEach((it, i) => (it.letter = i === 0 || initial(index[i - 1].name) !== initial(it.name) ? initial(it.name) : null));

  const n = persons.length;
  return {
    title: opts.treeName,
    edition: `Edição de ${longDate(opts.day)}`,
    stats: `${n} ${n === 1 ? "pessoa" : "pessoas"} · ${chapters.length} ${chapters.length === 1 ? "geração" : "gerações"}`,
    chapters,
    chronology: [...decades].map(([d, days]) => ({ decade: `Anos ${d}`, days })),
    places,
    index,
  };
}

/** Etiqueta Typst do grupo (só letras, números e hífenes). */
const groupLabel = (key: string) => `g-${key.replace(/[^A-Za-z0-9-]/g, "-")}`;

/** "Filhos" para vários; para um só, conforme o género. */
function childWord(kids: Person[]) {
  if (kids.length !== 1) return "Filhos";
  return kids[0].gender === "female" ? "Filha" : kids[0].gender === "male" ? "Filho" : "Filho(a)";
}

const COUNT = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze"];

/** "um filho", "uma filha", "duas filhas", "três filhos", "15 filhos". */
function kidsCount(kids: Person[]) {
  const girls = kids.every((k) => k.gender === "female");
  const n = kids.length;
  const word = n === 1 ? (girls ? "uma" : "um") : n === 2 ? (girls ? "duas" : "dois") : (COUNT[n] ?? String(n));
  return `${word} ${girls ? "filha" : "filho"}${n === 1 ? "" : "s"}`;
}

function lifespan(p: Person) {
  const b = p.birthDate?.slice(0, 4);
  const d = p.deathDate?.slice(0, 4);
  if (b && d) return `${b} – ${d}`;
  if (d) return `† ${d}`;
  return b ?? "";
}

/** Irmãos pela data de nascimento quando existe (como no mapa); os sem data ficam no lugar guardado. */
function birthOrder(persons: Person[], unions: Union[]): Union[] {
  const born = new Map<string, number>();
  for (const p of persons) if (p.birthDate) born.set(p.id, storedKey(p.birthDate));
  return unions.map((u) => {
    const slots = u.children.map((c, i) => (born.has(c) ? i : -1)).filter((i) => i >= 0);
    if (slots.length < 2) return u;
    const byDate = slots.map((i) => u.children[i]).sort((a, b) => born.get(a)! - born.get(b)!);
    const children = [...u.children];
    slots.forEach((i, k) => (children[i] = byDate[k]));
    return { ...u, children };
  });
}

/** Passos de parentesco até à pessoa principal (para o ramo dela vir primeiro). */
function distances(persons: Person[], unions: Union[], root: string | null) {
  const dist = new Map<string, number>();
  if (!root || !persons.some((p) => p.id === root)) return dist;
  const adj = new Map<string, string[]>(persons.map((p) => [p.id, []]));
  const link = (a: string, b: string) => (adj.get(a)?.push(b), adj.get(b)?.push(a));
  for (const u of unions) {
    const ps = [u.partnerA, u.partnerB].filter((x): x is string => !!x);
    if (ps.length === 2) link(ps[0], ps[1]);
    for (const c of u.children) ps.forEach((p) => link(p, c));
  }
  dist.set(root, 0);
  const queue = [root];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nx of adj.get(cur) ?? []) if (!dist.has(nx)) dist.set(nx, dist.get(cur)! + 1), queue.push(nx);
  }
  return dist;
}

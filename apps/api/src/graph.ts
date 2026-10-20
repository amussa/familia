import { impossibleChildLinks, type Person, type PersonFact, type Relation, type RelationInput, type TreeGraph, type Union } from "@familia/shared";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { db, type Db, type Tx } from "./db";
import { personFacts, persons, trees, unionChildren, unions } from "./db/schema";

type Executor = Db | Tx;

export function badRequest(message: string): never {
  throw new HTTPException(400, { message });
}

function toPerson(row: typeof persons.$inferSelect): Person {
  const { photoFile, createdAt: _c, updatedAt, ...rest } = row;
  return { ...rest, hasPhoto: !!photoFile, updatedAt: updatedAt.toISOString() };
}

export async function loadGraph(db: Executor, treeId: string) {
  // ordem fixa (por criação; irmãos pela posição guardada) para o desenho não se baralhar
  const [personRows, unionRows, childRows] = await Promise.all([
    db.select().from(persons).where(eq(persons.treeId, treeId)).orderBy(asc(persons.createdAt), asc(persons.id)),
    db.select().from(unions).where(eq(unions.treeId, treeId)).orderBy(asc(unions.createdAt), asc(unions.id)),
    db
      .select({ unionId: unionChildren.unionId, childId: unionChildren.childId })
      .from(unionChildren)
      .innerJoin(unions, eq(unions.id, unionChildren.unionId))
      .innerJoin(persons, eq(persons.id, unionChildren.childId))
      .where(eq(unions.treeId, treeId))
      .orderBy(asc(unionChildren.position), asc(persons.createdAt), asc(persons.id)),
  ]);
  const byUnion = new Map<string, string[]>();
  for (const c of childRows) byUnion.set(c.unionId, [...(byUnion.get(c.unionId) ?? []), c.childId]);
  return {
    persons: personRows.map(toPerson),
    unions: unionRows.map<Union>((u) => ({
      id: u.id,
      partnerA: u.partnerA,
      partnerB: u.partnerB,
      children: byUnion.get(u.id) ?? [],
    })),
  } satisfies Pick<TreeGraph, "persons" | "unions">;
}

export async function loadFacts(treeId: string): Promise<PersonFact[]> {
  const rows = await db.select().from(personFacts).where(eq(personFacts.treeId, treeId)).orderBy(personFacts.createdAt);
  return rows.map((f) => ({
    id: f.id,
    personId: f.personId,
    kind: f.kind as PersonFact["kind"],
    text: f.text,
    period: f.period,
    place: f.place,
    createdAt: f.createdAt.toISOString(),
  }));
}

/** Vista em memória do grafo para validar e decidir ligações. */
class Graph {
  constructor(public unions: Union[]) {}

  parentUnion(id: string) {
    return this.unions.find((u) => u.children.includes(id));
  }
  unionsOf(id: string) {
    return this.unions.filter((u) => u.partnerA === id || u.partnerB === id);
  }
  partnersOf(id: string) {
    return this.unionsOf(id).map((u) => (u.partnerA === id ? u.partnerB : u.partnerA)).filter((p): p is string => !!p);
  }
  parents(id: string) {
    const u = this.parentUnion(id);
    return u ? [u.partnerA, u.partnerB].filter((p): p is string => !!p) : [];
  }
  childrenOf(id: string) {
    return this.unionsOf(id).flatMap((u) => u.children);
  }
  ancestors(id: string) {
    return this.walk(id, (p) => this.parents(p));
  }
  descendants(id: string) {
    return this.walk(id, (p) => this.childrenOf(p));
  }
  private walk(start: string, next: (id: string) => string[]) {
    const seen = new Set<string>();
    const stack = next(start);
    while (stack.length) {
      const cur = stack.pop()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      stack.push(...next(cur));
    }
    return seen;
  }
}

async function createUnion(tx: Tx, treeId: string, partnerA: string | null, partnerB: string | null = null) {
  const [u] = await tx.insert(unions).values({ treeId, partnerA, partnerB }).returning({ id: unions.id });
  return u.id;
}

async function addChild(tx: Tx, unionId: string, childId: string) {
  // o novo irmão fica no fim da lista (a ordem dos irmãos nunca muda depois)
  const [{ next }] = await tx
    .select({ next: sql<number>`coalesce(max(${unionChildren.position}) + 1, 0)` })
    .from(unionChildren)
    .where(eq(unionChildren.unionId, unionId));
  await tx.insert(unionChildren).values({ unionId, childId, position: next });
}

/**
 * Cria (opcionalmente) uma pessoa nova e liga-a a `personId` segundo `relation`.
 * Devolve o id da outra pessoa.
 */
export async function applyRelation(tx: Tx, treeId: string, input: RelationInput) {
  const { unions: current, persons: people } = await loadGraph(tx, treeId);
  const g = new Graph(current);
  const x = input.personId;
  if (!people.some((p) => p.id === x)) badRequest("Pessoa não encontrada");

  let other: string;
  if (input.existingId) {
    other = input.existingId;
    if (other === x) badRequest("Não é possível ligar uma pessoa a si própria");
    if (!people.some((p) => p.id === other)) badRequest("Pessoa não encontrada");
  } else {
    const [row] = await tx
      .insert(persons)
      .values({ ...input.newPerson!, treeId })
      .returning({ id: persons.id });
    other = row.id;
  }
  const isNew = !input.existingId;

  switch (input.relation) {
    case "parent": {
      if (!isNew) {
        if (g.descendants(x).has(other)) badRequest("Essa pessoa é descendente — criaria um ciclo");
        if (g.parents(x).includes(other)) badRequest("Já são pai/mãe e filho/a");
        if (g.partnersOf(x).includes(other)) badRequest("São um casal: não podem ser também pai/mãe e filho/a");
      }
      const pu = g.parentUnion(x);
      if (pu) {
        if (!pu.partnerA) await tx.update(unions).set({ partnerA: other }).where(eq(unions.id, pu.id));
        else if (!pu.partnerB) await tx.update(unions).set({ partnerB: other }).where(eq(unions.id, pu.id));
        else badRequest("Esta pessoa já tem dois progenitores");
      } else {
        // se o progenitor existente tem exatamente uma união, o filho entra nela
        // (nunca numa união em que o próprio filho é cônjuge: seria filho de si próprio)
        const theirs = isNew ? [] : g.unionsOf(other).filter((u) => u.partnerA !== x && u.partnerB !== x);
        const unionId = theirs.length === 1 ? theirs[0].id : await createUnion(tx, treeId, other);
        await addChild(tx, unionId, x);
      }
      // outros filhos com o mesmo pai/mãe em falta (cada um no seu casal): fica no lugar vago de cada
      // casal; os casais que ficam iguais juntam-se num só (cleanupUnions)
      const done = new Set(pu ? [pu.id] : []);
      for (const y of input.alsoFor ?? []) {
        const yu = g.parentUnion(y);
        if (!yu || done.has(yu.id)) continue;
        if (g.descendants(y).has(other) || g.partnersOf(y).includes(other)) badRequest("Essa pessoa não pode ser pai/mãe de todos");
        if (yu.partnerA && yu.partnerB) badRequest("Um dos filhos já tem dois progenitores");
        await tx.update(unions).set(yu.partnerA ? { partnerB: other } : { partnerA: other }).where(eq(unions.id, yu.id));
        done.add(yu.id);
      }
      break;
    }

    case "partner": {
      if (!isNew && g.unionsOf(x).some((u) => u.partnerA === other || u.partnerB === other))
        badRequest("Já são cônjuges");
      if (!isNew && (g.parents(x).includes(other) || g.childrenOf(x).includes(other)))
        badRequest("São pai/mãe e filho/a: não podem ser também um casal");
      // se X tem filhos registados sem o outro progenitor, o novo cônjuge preenche esse lugar
      const single = g.unionsOf(x).filter((u) => !u.partnerA || !u.partnerB);
      if (single.length === 1) {
        const u = single[0];
        const slot = u.partnerA ? { partnerB: other } : { partnerA: other };
        await tx.update(unions).set(slot).where(eq(unions.id, u.id));
      } else {
        await createUnion(tx, treeId, x, other);
      }
      break;
    }

    case "child": {
      if (!isNew) {
        if (g.ancestors(x).has(other)) badRequest("Essa pessoa é antepassado — criaria um ciclo");
        if (g.parentUnion(other)) badRequest("Essa pessoa já tem pais registados");
        if (g.partnersOf(x).includes(other)) badRequest("São um casal: não podem ser também pai/mãe e filho/a");
      }
      let unionId = input.unionId;
      if (unionId) {
        if (!g.unionsOf(x).some((u) => u.id === unionId)) badRequest("União inválida");
      } else {
        const mine = g.unionsOf(x);
        if (mine.length > 1) badRequest("Indique com qual cônjuge é o filho/a");
        unionId = mine[0]?.id ?? (await createUnion(tx, treeId, x));
      }
      await addChild(tx, unionId, other);
      break;
    }

    case "sibling": {
      const px = g.parentUnion(x);
      const po = isNew ? undefined : g.parentUnion(other);
      if (!isNew) {
        if (g.ancestors(x).has(other) || g.descendants(x).has(other))
          badRequest("Essa pessoa já é antepassado ou descendente");
        if (px && po && px.id !== po.id) badRequest("Ambos já têm pais diferentes registados");
        if (px && po) badRequest("Já são irmãos");
      }
      if (po) {
        await addChild(tx, po.id, x);
      } else {
        // sem pais conhecidos: união vazia que só agrupa irmãos
        const unionId = px?.id ?? (await createUnion(tx, treeId, null));
        if (!px) await addChild(tx, unionId, x);
        await addChild(tx, unionId, other);
      }
      break;
    }
  }

  await cleanupUnions(tx, treeId);
  await assertAcyclic(tx, treeId);
  await assertDrawable(tx, treeId, current);
  return other;
}

/** A relação "who é `is` de of" já existe? */
export async function relationExists(tx: Executor, treeId: string, who: string, is: Relation, of: string) {
  const { unions: current } = await loadGraph(tx, treeId);
  const g = new Graph(current);
  switch (is) {
    case "parent":
      return g.parents(of).includes(who);
    case "child":
      return g.parents(who).includes(of);
    case "partner":
      return g.partnersOf(who).includes(of);
    case "sibling": {
      const u = g.parentUnion(who);
      return !!u && u.children.includes(of);
    }
  }
}

/**
 * Desfaz uma relação concreta: `otherId` é `relation` de `personId`
 * (ex.: relation "parent" → otherId é pai/mãe de personId).
 * Com `wholeUnion`, quem era filho/a sai da união toda, sem ficar com o outro progenitor.
 */
export async function removeRelation(
  tx: Tx,
  treeId: string,
  personId: string,
  otherId: string,
  relation: Relation,
  { wholeUnion = false } = {},
) {
  const { unions: current } = await loadGraph(tx, treeId);
  const g = new Graph(current);

  switch (relation) {
    case "parent":
      await detachParent(tx, treeId, g, personId, otherId, wholeUnion);
      break;
    case "child":
      await detachParent(tx, treeId, g, otherId, personId, wholeUnion);
      break;
    case "partner": {
      // os filhos em comum ficam com personId
      const shared = g.unionsOf(personId).filter((u) => u.partnerA === otherId || u.partnerB === otherId);
      if (!shared.length) badRequest("Relação não encontrada");
      for (const u of shared) {
        const slot = u.partnerA === otherId ? { partnerA: null } : { partnerB: null };
        await tx.update(unions).set(slot).where(eq(unions.id, u.id));
      }
      break;
    }
    case "sibling": {
      // a outra pessoa sai do grupo de irmãos (e por isso deixa de ter estes pais)
      const u = g.parentUnion(personId);
      if (!u || !u.children.includes(otherId)) badRequest("Relação não encontrada");
      await tx.delete(unionChildren).where(and(eq(unionChildren.unionId, u.id), eq(unionChildren.childId, otherId)));
      break;
    }
  }
  await cleanupUnions(tx, treeId);
  await assertAcyclic(tx, treeId);
}

/**
 * Retira `parentId` dos pais de `childId`, sem mexer nos irmãos nem no outro progenitor.
 * Com `wholeUnion`, o filho perde também o outro progenitor.
 */
async function detachParent(tx: Tx, treeId: string, g: Graph, childId: string, parentId: string, wholeUnion: boolean) {
  const u = g.parentUnion(childId);
  if (!u || (u.partnerA !== parentId && u.partnerB !== parentId)) badRequest("Relação não encontrada");
  const remaining = u.partnerA === parentId ? u.partnerB : u.partnerA;
  if (wholeUnion) {
    await tx.delete(unionChildren).where(and(eq(unionChildren.unionId, u.id), eq(unionChildren.childId, childId)));
  } else if (u.children.length === 1) {
    // filho único desta união: basta tirar o progenitor errado
    const slot = u.partnerA === parentId ? { partnerA: null } : { partnerB: null };
    await tx.update(unions).set(slot).where(eq(unions.id, u.id));
  } else {
    // os irmãos mantêm os dois pais; este filho passa a ter só o outro progenitor
    await tx.delete(unionChildren).where(and(eq(unionChildren.unionId, u.id), eq(unionChildren.childId, childId)));
    if (remaining) {
      const theirs = g.unionsOf(remaining).find((x) => x.id !== u.id && (!x.partnerA || !x.partnerB));
      await addChild(tx, theirs?.id ?? (await createUnion(tx, treeId, remaining)), childId);
    }
  }
}

/**
 * Rede de segurança: ninguém pode ser antepassado de si próprio.
 * Chamada no fim de cada alteração, dentro da transação — se falhar, nada é gravado.
 */
export async function assertAcyclic(tx: Executor, treeId: string) {
  const { unions: all } = await loadGraph(tx, treeId);
  const parents = new Map<string, string[]>();
  for (const u of all)
    for (const c of u.children)
      parents.set(c, [...(parents.get(c) ?? []), ...[u.partnerA, u.partnerB].filter((p): p is string => !!p)]);
  const state = new Map<string, 1 | 2>(); // 1 = a visitar, 2 = visto
  const visit = (id: string): boolean => {
    if (state.get(id) === 2) return false;
    if (state.get(id) === 1) return true;
    state.set(id, 1);
    for (const p of parents.get(id) ?? []) if (visit(p)) return true;
    state.set(id, 2);
    return false;
  };
  for (const id of parents.keys())
    if (visit(id)) badRequest("Esta ligação criaria um ciclo: alguém ficaria antepassado de si próprio");
}

/**
 * Ninguém pode ficar ao mesmo tempo acima e abaixo da mesma pessoa (ex.: filha da mulher do próprio
 * filho): o desenho não tem gerações possíveis. Só recusa problemas novos, para uma árvore que já
 * tenha um continuar editável (e poder ser corrigida).
 */
async function assertDrawable(tx: Executor, treeId: string, before: Union[]) {
  const { unions: after } = await loadGraph(tx, treeId);
  if (impossibleChildLinks(after).size > impossibleChildLinks(before).size)
    badRequest("Esta ligação não é possível: alguém ficaria ao mesmo tempo acima e abaixo da mesma pessoa na árvore (por exemplo, filho/a do cônjuge do próprio filho)");
}

/** O mesmo casal só tem uma união: duplicados são fundidos e os filhos juntam-se. */
async function mergeDuplicateUnions(tx: Executor, treeId: string) {
  const { unions: all } = await loadGraph(tx, treeId);
  const byCouple = new Map<string, Union[]>();
  for (const u of all) {
    if (!u.partnerA || !u.partnerB) continue;
    const key = [u.partnerA, u.partnerB].sort().join("|");
    byCouple.set(key, [...(byCouple.get(key) ?? []), u]);
  }
  for (const [keep, ...dups] of byCouple.values()) {
    for (const d of dups) {
      for (const c of d.children) {
        await tx.delete(unionChildren).where(and(eq(unionChildren.unionId, d.id), eq(unionChildren.childId, c)));
        if (!keep.children.includes(c)) await addChild(tx as Tx, keep.id, c);
      }
      await tx.delete(unions).where(eq(unions.id, d.id));
    }
  }
}

/** Remove uniões que deixaram de ter significado. */
export async function cleanupUnions(tx: Executor, treeId: string) {
  await mergeDuplicateUnions(tx, treeId);
  const childCount = sql<number>`(select count(*) from ${unionChildren} where ${unionChildren.unionId} = ${unions.id})`;
  await tx.delete(unions).where(
    and(
      eq(unions.treeId, treeId),
      or(
        // sem pais e menos de 2 filhos: não agrupa nada
        and(isNull(unions.partnerA), isNull(unions.partnerB), sql`${childCount} < 2`),
        // um só progenitor e nenhum filho
        and(or(isNull(unions.partnerA), isNull(unions.partnerB)), sql`${childCount} = 0`),
      ),
    ),
  );
}

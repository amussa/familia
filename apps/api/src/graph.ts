import type { Person, RelationInput, TreeGraph, Union } from "@familia/shared";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { Db, Tx } from "./db";
import { persons, trees, unionChildren, unions } from "./db/schema";

type Executor = Db | Tx;

export function badRequest(message: string): never {
  throw new HTTPException(400, { message });
}

function toPerson(row: typeof persons.$inferSelect): Person {
  const { photoFile, createdAt: _c, updatedAt, ...rest } = row;
  return { ...rest, hasPhoto: !!photoFile, updatedAt: updatedAt.toISOString() };
}

export async function loadGraph(db: Executor, treeId: string) {
  const [personRows, unionRows, childRows] = await Promise.all([
    db.select().from(persons).where(eq(persons.treeId, treeId)),
    db.select().from(unions).where(eq(unions.treeId, treeId)),
    db
      .select({ unionId: unionChildren.unionId, childId: unionChildren.childId })
      .from(unionChildren)
      .innerJoin(unions, eq(unions.id, unionChildren.unionId))
      .where(eq(unions.treeId, treeId)),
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
  } satisfies Omit<TreeGraph, "tree">;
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
  await tx.insert(unionChildren).values({ unionId, childId });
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
      }
      const pu = g.parentUnion(x);
      if (pu) {
        if (!pu.partnerA) await tx.update(unions).set({ partnerA: other }).where(eq(unions.id, pu.id));
        else if (!pu.partnerB) await tx.update(unions).set({ partnerB: other }).where(eq(unions.id, pu.id));
        else badRequest("Esta pessoa já tem dois progenitores");
      } else {
        // se o progenitor existente tem exatamente uma união, o filho entra nela
        const theirs = isNew ? [] : g.unionsOf(other);
        const unionId = theirs.length === 1 ? theirs[0].id : await createUnion(tx, treeId, other);
        await addChild(tx, unionId, x);
      }
      break;
    }

    case "partner": {
      if (!isNew && g.unionsOf(x).some((u) => u.partnerA === other || u.partnerB === other))
        badRequest("Já são cônjuges");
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
  return other;
}

/** Remove uniões que deixaram de ter significado. */
export async function cleanupUnions(tx: Executor, treeId: string) {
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

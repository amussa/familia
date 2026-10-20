import type { Person, TreeGraph, Union } from "@familia/shared";

/** Consultas de parentesco sobre o grafo carregado no cliente. */
export function relatives(graph: TreeGraph, id: string) {
  const byId = new Map(graph.persons.map((p) => [p.id, p]));
  const pick = (ids: (string | null)[]) =>
    ids.filter((x): x is string => !!x && x !== id).map((x) => byId.get(x)).filter((p): p is Person => !!p);

  const parentUnion = graph.unions.find((u) => u.children.includes(id));
  const ownUnions = graph.unions.filter((u) => u.partnerA === id || u.partnerB === id);
  return {
    parentUnion,
    ownUnions,
    parents: pick(parentUnion ? [parentUnion.partnerA, parentUnion.partnerB] : []),
    siblings: pick(parentUnion?.children ?? []),
    partners: pick(ownUnions.map((u) => (u.partnerA === id ? u.partnerB : u.partnerA))),
    children: pick(ownUnions.flatMap((u) => u.children)),
  };
}

export function partnerOf(u: Union, id: string) {
  return u.partnerA === id ? u.partnerB : u.partnerA;
}

/** Primeiros nomes em lista: "Omar, Zorah e Aissa". */
export function nameList(ps: Pick<Person, "firstName">[]) {
  const n = ps.map((p) => p.firstName);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}` : (n[0] ?? "");
}

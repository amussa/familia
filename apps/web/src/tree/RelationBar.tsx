import { lifeSpan, nameWithNickname, shortName, type Person, type Relation, type TreeGraph } from "@familia/shared";
import { ChevronRight, Heart, MoreHorizontal, Sparkles, Users, X } from "lucide-react";
import { useState } from "react";
import { cx } from "../components/ui";
import type { MissingParent } from "./layout";
import { Avatar, MissingAvatar, missingLabel } from "./nodes";
import { RelationDialog, relationWord } from "./RelationDialog";

/**
 * Linha escolhida na árvore. Com `childId`: o último troço até ao cartão de um filho (ele e os pais).
 * Sem: o ponto do casal ou um troço partilhado (os cônjuges e todos os filhos dessa união).
 */
export type RelationPick = { unionId: string; childId?: string };

type Row = {
  person: Person;
  label: string;
  /** corrigir ou remover esta relação (abre o diálogo) */
  fix?: { person: Person; other: Person; relation: Relation };
  /** filho de um casal: abre a relação dele com os pais */
  open?: RelationPick;
};

const names = (ps: Person[]) => ps.map((p) => p.firstName).join(" e ");
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** O que a linha liga, em pessoas e frases; null se já não existir (ex.: a relação foi removida). */
export function describeRelation(graph: TreeGraph, pick: RelationPick) {
  const u = graph.unions.find((x) => x.id === pick.unionId);
  if (!u) return null;
  const byId = (id: string | null) => (id ? graph.persons.find((p) => p.id === id) : undefined);
  const parents = [byId(u.partnerA), byId(u.partnerB)].filter((p): p is Person => !!p);
  const children = u.children.map(byId).filter((p): p is Person => !!p);
  if (!parents.length) return null;

  if (pick.childId) {
    const child = children.find((c) => c.id === pick.childId);
    if (!child) return null;
    const rows: Row[] = [
      { person: child, label: `${relationWord("child", child.gender)} de ${names(parents)}` },
      ...parents.map((p) => ({
        person: p,
        label: `${relationWord("parent", p.gender)} de ${child.firstName}`,
        fix: { person: child, other: p, relation: "parent" as const },
      })),
    ];
    const title = parents.length > 1 ? `Pais de ${child.firstName}` : `${cap(relationWord("parent", parents[0].gender))} de ${child.firstName}`;
    return { kind: "child" as const, title, rows, edges: edgesOf(u, [child.id]) };
  }

  const [a, b] = parents;
  const rows: Row[] = b
    ? [
        { person: a, label: `cônjuge de ${b.firstName}`, fix: { person: b, other: a, relation: "partner" } },
        { person: b, label: `cônjuge de ${a.firstName}`, fix: { person: a, other: b, relation: "partner" } },
      ]
    : [{ person: a, label: children.length ? `${relationWord("parent", a.gender)} de ${names(children)}` : "" }];
  for (const c of children) {
    const label = `${relationWord("child", c.gender)} de ${names(parents)}`;
    // com um só progenitor, a relação corrige-se aqui; com dois, abre-se a do filho com cada um
    rows.push(b ? { person: c, label, open: { unionId: u.id, childId: c.id } } : { person: c, label, fix: { person: a, other: c, relation: "child" } });
  }
  const title = b ? (children.length ? "Casal e filhos" : "Casal") : `Filhos de ${a.firstName}`;
  return { kind: b ? ("partner" as const) : ("child" as const), title, rows, edges: edgesOf(u, u.children) };
}

/** Ids das linhas a destacar: as dos cônjuges até ao ponto e as dos filhos indicados. */
function edgesOf(u: TreeGraph["unions"][number], children: string[]) {
  return new Set([
    ...[u.partnerA, u.partnerB].filter((p): p is string => !!p).map((p) => `${p}>${u.id}`),
    ...children.map((c) => `${u.id}>${c}`),
  ]);
}

/**
 * Relação escolhida tocando numa linha: quem liga e, para quem pode editar, corrigir ou remover.
 * Telemóvel: barra fixa em baixo. Computador: cartão compacto no canto inferior direito (como o da pessoa).
 */
export function RelationBar({
  graph,
  pick,
  canEdit,
  onSelect,
  onPick,
  onClose,
}: {
  graph: TreeGraph;
  pick: RelationPick;
  canEdit: boolean;
  onSelect: (id: string) => void;
  /** passa para outra relação (a de um filho com os pais) */
  onPick: (pick: RelationPick) => void;
  onClose: () => void;
}) {
  const [fix, setFix] = useState<Row["fix"] | null>(null);
  const rel = describeRelation(graph, pick);
  if (!rel) return null;
  return (
    <div className="absolute inset-x-0 bottom-0 z-20 bg-card rounded-t-3xl border-t border-line shadow-[0_-8px_30px_rgba(0,0,0,0.12)] px-4 pt-2 pb-[max(14px,env(safe-area-inset-bottom))] md:inset-x-auto md:right-4 md:bottom-4 md:w-[360px] md:rounded-3xl md:border md:pt-3 md:pb-4 md:shadow-xl">
      <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line md:hidden" />
      <div className="flex items-center gap-2 mb-1">
        <span className="h-8 w-8 grid place-items-center rounded-full bg-brand-soft text-brand shrink-0">
          {rel.kind === "partner" ? <Heart size={16} /> : <Users size={16} />}
        </span>
        <h2 className="flex-1 font-semibold">{rel.title}</h2>
        <button onClick={onClose} className="h-11 w-11 grid place-items-center rounded-full hover:bg-ink/5 text-muted cursor-pointer" aria-label="Fechar">
          <X size={20} />
        </button>
      </div>
      <ul className="-mx-2 max-h-[40vh] overflow-y-auto">
        {rel.rows.map((r) => (
          <li key={r.person.id} className="flex items-center">
            <button
              onClick={() => onSelect(r.person.id)}
              className="flex-1 flex items-center gap-3 px-2 py-1.5 rounded-xl hover:bg-paper text-left cursor-pointer min-w-0"
            >
              <Avatar person={r.person} size={36} />
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{nameWithNickname(r.person)}</span>
                <span className="block text-xs text-muted truncate">{[r.label, lifeSpan(r.person)].filter(Boolean).join(" · ")}</span>
              </span>
            </button>
            {canEdit && r.fix && (
              <button
                onClick={() => setFix(r.fix)}
                title={`Corrigir ou remover: ${r.label}`}
                aria-label={`Corrigir ou remover: ${r.person.firstName}, ${r.label}`}
                className="h-11 w-11 grid place-items-center rounded-full text-muted hover:text-ink hover:bg-ink/5 cursor-pointer"
              >
                <MoreHorizontal size={18} />
              </button>
            )}
            {r.open && (
              <button
                onClick={() => onPick(r.open!)}
                title={`Ver a relação de ${r.person.firstName} com os pais`}
                aria-label={`Ver a relação de ${r.person.firstName} com os pais`}
                className="h-11 w-11 grid place-items-center rounded-full text-muted hover:text-ink hover:bg-ink/5 cursor-pointer"
              >
                <ChevronRight size={18} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {fix && <RelationDialog graph={graph} {...fix} onClose={() => setFix(null)} />}
    </div>
  );
}

/** Linhas a destacar de um "?" escolhido: as do casal (com o "?") e as dos filhos. */
export function missingEdges(graph: TreeGraph, missing: MissingParent) {
  const ids = new Set<string>();
  for (const id of missing.unionIds) {
    const u = graph.unions.find((x) => x.id === id);
    if (!u) continue;
    [u.partnerA, u.partnerB, missing.id].forEach((p) => p && ids.add(`${p}>${u.id}`));
    u.children.forEach((c) => ids.add(`${u.id}>${c}`));
  }
  return ids;
}

/** "Omar, Zorah e Aissa" */
const list = (ps: Person[]) => {
  const n = ps.map((p) => p.firstName);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}` : (n[0] ?? "");
};

/**
 * "?" escolhido (pai ou mãe em falta), compacto como o da pessoa: de quem falta (a relação fica em
 * destaque na árvore), o link para indicar quem é e, com IA, "Descrever a família" (do pai ou da mãe
 * conhecido; sem nenhum, do primeiro irmão).
 * Telemóvel: barra fixa em baixo. Computador: cartão compacto no canto inferior direito.
 */
export function MissingBar({
  graph,
  missing,
  canEdit,
  onAdd,
  onDescribe,
  onClose,
}: {
  graph: TreeGraph;
  missing: MissingParent;
  canEdit: boolean;
  /** abre o formulário para indicar quem é */
  onAdd: () => void;
  /** descrição por IA da família desta pessoa; ausente quando não está configurada */
  onDescribe?: (personId: string) => void;
  onClose: () => void;
}) {
  const byId = (id: string | null) => (id ? graph.persons.find((p) => p.id === id) : undefined);
  const unions = missing.unionIds.map((id) => graph.unions.find((u) => u.id === id)).filter((u) => !!u);
  const parent = unions.map((u) => byId(u.partnerA) ?? byId(u.partnerB)).find((p) => !!p);
  const children = unions.flatMap((u) => u.children.map(byId)).filter((p): p is Person => !!p);
  if (!children.length) return null;
  const word = missingLabel[missing.gender];
  const subject = parent ?? children[0];
  return (
    <div className="absolute inset-x-0 bottom-0 z-20 bg-card rounded-t-3xl border-t border-line shadow-[0_-8px_30px_rgba(0,0,0,0.12)] px-4 pt-2 pb-[max(14px,env(safe-area-inset-bottom))] md:inset-x-auto md:right-4 md:bottom-4 md:w-[360px] md:rounded-3xl md:border md:pt-3 md:pb-4 md:shadow-xl">
      <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line md:hidden" />
      <div className="flex items-center gap-2">
        <button
          onClick={canEdit ? onAdd : undefined}
          className={cx("flex-1 min-w-0 flex items-center gap-3 text-left py-1", canEdit ? "cursor-pointer" : "cursor-default")}
        >
          <MissingAvatar gender={missing.gender} size={44} />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold truncate" title={`${word} de ${list(children)}`}>
              {word} de {list(children)}
            </span>
            <span className="flex items-center gap-1 text-sm text-brand font-medium">
              <span className="text-muted font-normal">em falta{canEdit && " ·"}</span>
              {canEdit && (
                <>
                  Adicionar {word.toLowerCase()} <ChevronRight size={15} />
                </>
              )}
            </span>
          </span>
        </button>
        <button onClick={onClose} className="h-11 w-11 grid place-items-center rounded-full hover:bg-ink/5 text-muted cursor-pointer" aria-label="Fechar">
          <X size={20} />
        </button>
      </div>
      {canEdit && onDescribe && (
        <button
          onClick={() => onDescribe(subject.id)}
          className="mt-3 w-full h-14 px-4 min-w-0 flex items-center justify-center gap-2 rounded-2xl bg-brand text-white text-base font-semibold shadow-md active:scale-[0.99] transition-transform cursor-pointer"
        >
          <Sparkles size={20} className="shrink-0" /> <span className="truncate">Descrever a família de {shortName(subject)}</span>
        </button>
      )}
    </div>
  );
}

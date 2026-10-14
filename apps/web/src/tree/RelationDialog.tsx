import { RELATIONS, type Gender, type Person, type Relation, type TreeGraph } from "@familia/shared";
import { ArrowRight, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, ErrorText, Modal, cx } from "../components/ui";
import { api } from "../lib/api";
import { relatives } from "../lib/relations";
import { useGraphMutation } from "./dialogs";
import { Avatar } from "./nodes";

/** "pai", "mãe" ou "pai/mãe" consoante o género conhecido. */
export function relationWord(relation: Relation, gender: Gender) {
  const words: Record<Relation, [string, string, string]> = {
    parent: ["pai", "mãe", "pai/mãe"],
    child: ["filho", "filha", "filho/a"],
    sibling: ["irmão", "irmã", "irmão/irmã"],
    partner: ["cônjuge", "cônjuge", "cônjuge"],
  };
  const [m, f, u] = words[relation];
  return gender === "male" ? m : gender === "female" ? f : u;
}

const names = (ps: Person[]) => ps.map((p) => p.firstName).join(" e ");

/** O que acontece ao remover: dito em linguagem simples antes de confirmar. */
function consequence(graph: TreeGraph, person: Person, other: Person, relation: Relation) {
  const rel = relatives(graph, person.id);
  const p = person.firstName;
  const o = other.firstName;
  switch (relation) {
    case "parent":
      return `${o} deixa de ser ${relationWord("parent", other.gender)} de ${p}.${
        rel.siblings.length ? ` Os irmãos de ${p} não são afetados.` : ""
      }`;
    case "child":
      return `${o} deixa de ser ${relationWord("child", other.gender)} de ${p}. O outro progenitor de ${o}, se existir, mantém-se.`;
    case "partner": {
      const common = rel.ownUnions
        .filter((u) => u.partnerA === other.id || u.partnerB === other.id)
        .flatMap((u) => u.children)
        .map((id) => graph.persons.find((x) => x.id === id))
        .filter((x): x is Person => !!x);
      return `${p} e ${o} deixam de ser um casal.${common.length ? ` Os filhos em comum (${names(common)}) ficam só como filhos de ${p}.` : ""}`;
    }
    case "sibling":
      return `${o} deixa de ser ${relationWord("sibling", other.gender)} de ${p}.${
        rel.parents.length ? ` ${o} deixa também de estar ligado/a a ${names(rel.parents)} como filho/a.` : ""
      }`;
  }
}

/** Corrigir ou remover a relação: `other` é `relation` de `person`. */
export function RelationDialog({
  graph,
  person,
  other,
  relation,
  onClose,
}: {
  graph: TreeGraph;
  person: Person;
  other: Person;
  relation: Relation;
  onClose: () => void;
}) {
  const treeId = graph.tree.id;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const remove = useGraphMutation(treeId, () => api.removeRelation(person.id, other.id, relation));
  const change = useGraphMutation(treeId, (to: Relation) => api.changeRelation(person.id, other.id, relation, to));
  const pending = remove.isPending || change.isPending;

  return (
    <Modal title="Corrigir relação" onClose={onClose}>
      <div className="space-y-5">
        <div className="flex items-center gap-3 rounded-2xl bg-paper p-3">
          <Avatar person={other} size={40} />
          <p className="text-sm">
            <span className="font-semibold">{other.firstName}</span> está {other.gender === "female" ? "registada" : other.gender === "male" ? "registado" : "registado/a"} como{" "}
            <span className="font-semibold">{relationWord(relation, other.gender)}</span> de{" "}
            <span className="font-semibold">{person.firstName}</span>
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Na verdade é…</h3>
          {RELATIONS.filter((r) => r !== relation).map((r) => (
            <Button
              key={r}
              variant="secondary"
              className="w-full justify-between h-12"
              disabled={pending}
              onClick={() => change.mutateAsync(r).then(onClose, () => {})}
            >
              <span>
                {other.firstName} é <strong>{relationWord(r, other.gender)}</strong> de {person.firstName}
              </span>
              <ArrowRight size={16} className="text-muted" />
            </Button>
          ))}
          <ErrorText error={change.error} />
        </section>

        <section className="border-t border-line pt-4 space-y-2">
          {!confirmRemove ? (
            <Button variant="danger" className="w-full justify-start" disabled={pending} onClick={() => setConfirmRemove(true)}>
              <Trash2 size={16} /> Remover esta relação
            </Button>
          ) : (
            <div className="rounded-2xl border border-danger/30 bg-danger-soft p-3 space-y-3">
              <p className="text-sm text-danger">{consequence(graph, person, other, relation)}</p>
              <p className="text-xs text-danger/70">As pessoas não são apagadas, só a relação entre elas.</p>
              <div className="flex gap-2">
                <Button
                  className={cx("flex-1 bg-red-700 hover:bg-red-800")}
                  disabled={pending}
                  onClick={() => remove.mutateAsync().then(onClose, () => {})}
                >
                  {remove.isPending ? "A remover…" : "Remover"}
                </Button>
                <Button variant="secondary" onClick={() => setConfirmRemove(false)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
          <ErrorText error={remove.error} />
        </section>
      </div>
    </Modal>
  );
}

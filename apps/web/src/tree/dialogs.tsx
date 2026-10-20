import { fullName, lifeSpan, nameWithNickname, type Gender, type Person, type Relation, type TreeGraph } from "@familia/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, ErrorText, Field, Input, Modal, Segmented, cx } from "../components/ui";
import { api } from "../lib/api";
import { partnerOf, relatives } from "../lib/relations";
import { Avatar } from "./nodes";
import { PersonForm, toFormValues } from "./PersonForm";

/** Mutação que devolve o grafo atualizado e o coloca na cache. */
export function useGraphMutation<V, R extends { graph: TreeGraph }>(treeId: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      qc.setQueryData(["tree", treeId], r.graph);
      qc.invalidateQueries({ queryKey: ["history"] });
      qc.invalidateQueries({ queryKey: ["activity", treeId] });
    },
  });
}

export const relationTitle: Record<Relation, string> = {
  parent: "Adicionar pai ou mãe",
  partner: "Adicionar cônjuge",
  child: "Adicionar filho ou filha",
  sibling: "Adicionar irmão ou irmã",
};

const opposite = (g: Gender): Gender => (g === "male" ? "female" : g === "female" ? "male" : "unknown");

function defaultGender(graph: TreeGraph, person: Person, relation: Relation): Gender {
  if (relation === "partner") return opposite(person.gender);
  if (relation === "parent") {
    const existing = relatives(graph, person.id).parents[0];
    return existing ? opposite(existing.gender) : "unknown";
  }
  return "unknown";
}

export function QuickAddDialog({
  graph,
  personId,
  relation,
  gender,
  onClose,
  onCreated,
}: {
  graph: TreeGraph;
  personId: string;
  relation: Relation;
  /** género já sabido (ex.: tocou-se no "?" da mãe em falta) */
  gender?: Gender;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const person = graph.persons.find((p) => p.id === personId)!;
  const [mode, setMode] = useState<"new" | "existing">("new");
  const ownUnions = relatives(graph, personId).ownUnions;
  const byId = new Map(graph.persons.map((p) => [p.id, p]));
  const [unionId, setUnionId] = useState(ownUnions[0]?.id);

  const m = useGraphMutation(graph.tree.id, api.relate.bind(null, graph.tree.id));
  const base = { relation, personId, unionId: relation === "child" && ownUnions.length > 1 ? unionId : undefined };

  async function done(p: Promise<{ personId: string }>) {
    const r = await p;
    onCreated(r.personId);
    onClose();
  }

  const title = relation === "parent" && gender === "male" ? "Adicionar pai" : relation === "parent" && gender === "female" ? "Adicionar mãe" : relationTitle[relation];
  return (
    <Modal title={`${title} · ${person.firstName}`} onClose={onClose}>
      <div className="space-y-4">
        {relation === "child" && ownUnions.length > 1 && (
          <Field label="Filho/a de quem?">
            <div className="flex flex-wrap gap-2">
              {ownUnions.map((u) => {
                const partner = partnerOf(u, personId);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setUnionId(u.id)}
                    className={cx(
                      "px-3 h-9 rounded-xl border text-sm cursor-pointer",
                      unionId === u.id ? "border-brand bg-brand-soft font-medium" : "border-line bg-card",
                    )}
                  >
                    {person.firstName} & {partner ? byId.get(partner)?.firstName : "?"}
                  </button>
                );
              })}
            </div>
          </Field>
        )}

        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "new", label: "Pessoa nova" },
            { value: "existing", label: "Já está na árvore" },
          ]}
        />

        {mode === "new" ? (
          <PersonForm
            compact
            initial={{ ...toFormValues(), gender: gender ?? defaultGender(graph, person, relation) }}
            pending={m.isPending}
            submitLabel="Adicionar"
            onSubmit={(newPerson) => done(m.mutateAsync({ ...base, newPerson }))}
          />
        ) : (
          <>
            <PersonPicker
              persons={graph.persons.filter((p) => p.id !== personId)}
              onPick={(p) => done(m.mutateAsync({ ...base, existingId: p.id })).catch(() => {})}
            />
            <ErrorText error={m.error} />
          </>
        )}
      </div>
    </Modal>
  );
}

export function PersonPicker({ persons, onPick }: { persons: Person[]; onPick: (p: Person) => void }) {
  const [q, setQ] = useState("");
  const results = useMemo(() => searchPersons(persons, q).slice(0, 30), [persons, q]);
  return (
    <div className="space-y-2">
      {/* a procura fica à vista enquanto se percorre a lista */}
      <div className="sticky top-0 z-10 -mt-2 pt-2 pb-1 bg-card">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar por nome…" className="pl-9" autoFocus />
        </div>
      </div>
      <ul className="-mx-1">
        {results.map((p) => (
          <li key={p.id}>
            <button
              onClick={() => onPick(p)}
              className="w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-paper text-left cursor-pointer"
            >
              <Avatar person={p} size={36} />
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{nameWithNickname(p)}</span>
                <span className="block text-xs text-muted">{lifeSpan(p)}</span>
              </span>
            </button>
          </li>
        ))}
        {!results.length && <li className="text-sm text-muted px-2 py-3">Ninguém encontrado</li>}
      </ul>
    </div>
  );
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function searchPersons(persons: Person[], q: string) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  const list = terms.length ? persons.filter((p) => terms.every((t) => norm(nameWithNickname(p)).includes(t))) : persons;
  return [...list].sort((a, b) => fullName(a).localeCompare(fullName(b)));
}

/**
 * A pessoa da árvore com o nome da conta: o primeiro nome (ou a alcunha) tem de ser o primeiro da
 * conta e os outros nomes da conta têm de estar no da pessoa. "Akil Mussa" é o Akil Abdul Gani
 * Mussa, não a filha Nayara Akil Mussa. Só quando há exatamente uma.
 */
export function personForAccount(persons: Person[], accountName: string | undefined) {
  const want = norm(accountName ?? "").split(/\s+/).filter(Boolean);
  if (!want.length) return null;
  const found = persons.filter((p) => {
    const words = new Set(norm(nameWithNickname(p).replace(/[“”]/g, "")).split(/\s+/));
    const first = norm(p.firstName).split(/\s+/)[0];
    return (want[0] === first || want[0] === norm(p.nickname ?? "")) && want.every((w) => words.has(w));
  });
  return found.length === 1 ? found[0].id : null;
}

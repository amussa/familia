import { fullName, lifeSpan, nameWithNickname, type Gender, type Person, type Relation, type TreeGraph } from "@familia/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Network, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, ErrorText, Field, Input, Modal, Segmented, cx } from "../components/ui";
import { api } from "../lib/api";
import { nameList, partnerOf, relatives } from "../lib/relations";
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

/** Escolhas do diálogo de adicionar que voltam depois de escolher na árvore. */
export type AddPickState = { chosen: string[]; unionId?: string };

export function QuickAddDialog({
  graph,
  personId,
  relation,
  gender,
  missingIn,
  restore,
  onPickInTree,
  onClose,
  onCreated,
}: {
  graph: TreeGraph;
  personId: string;
  relation: Relation;
  /** género já sabido (ex.: tocou-se no "?" da mãe em falta) */
  gender?: Gender;
  /** "?" de um pai ou mãe em falta: os casais a que falta (pode ficar em todos) */
  missingIn?: string[];
  /** de volta de "Escolher na árvore": as escolhas de antes e a pessoa tocada (se houver) */
  restore?: AddPickState & { pickedId?: string };
  /** escolher a pessoa tocando-lhe na árvore (o diálogo fecha e volta depois); `exclude`: quem não pode ser */
  onPickInTree?: (state: AddPickState & { exclude: string[] }) => void;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [mode, setMode] = useState<"new" | "existing">(restore ? "existing" : "new");
  const byId = new Map(graph.persons.map((p) => [p.id, p]));
  // "?": os filhos de cada casal a que falta; o pai/mãe fica nos casais escolhidos (todos, à partida)
  const missing = (missingIn ?? []).map((id) => graph.unions.find((u) => u.id === id)).filter((u) => !!u && u.children.length > 0);
  const [chosen, setChosen] = useState(() => restore?.chosen ?? missing.map((u) => u!.id));
  const targets = missing.filter((u) => chosen.includes(u!.id)).map((u) => u!.children[0]);
  const child = targets[0] ?? personId;
  const person = byId.get(child)!;
  const ownUnions = relatives(graph, child).ownUnions;
  const [unionId, setUnionId] = useState(restore?.unionId ?? ownUnions[0]?.id);
  const exclude = [child, ...targets];
  // escolhida na árvore: confirma-se antes de ligar (um toque ao lado não liga ninguém)
  const [pickedId, setPickedId] = useState(restore?.pickedId);
  const picked = pickedId && !exclude.includes(pickedId) ? byId.get(pickedId) : undefined;

  const m = useGraphMutation(graph.tree.id, api.relate.bind(null, graph.tree.id));
  const base = {
    relation,
    personId: child,
    unionId: relation === "child" && ownUnions.length > 1 ? unionId : undefined,
    alsoFor: targets.length > 1 ? targets.slice(1) : undefined,
  };

  async function done(p: Promise<{ personId: string }>) {
    const r = await p;
    onCreated(r.personId);
    onClose();
  }

  const word = gender === "male" ? "Pai" : gender === "female" ? "Mãe" : "Pai ou mãe";
  const title = relation === "parent" && gender === "male" ? "Adicionar pai" : relation === "parent" && gender === "female" ? "Adicionar mãe" : relationTitle[relation];
  const childrenOf = (u: (typeof missing)[number]) => u!.children.map((c) => byId.get(c)).filter((p): p is Person => !!p);
  return (
    <Modal title={missing.length ? title : `${title} · ${person.firstName}`} onClose={onClose}>
      <div className="space-y-4">
        {missing.length > 1 && (
          // filhos em casais diferentes (talvez de mães ou pais diferentes): escolher de quem é
          <Field label={`${word} de`}>
            <div className="flex flex-wrap gap-2">
              {missing.map((u) => (
                <button
                  key={u!.id}
                  type="button"
                  onClick={() => setChosen((c) => (c.includes(u!.id) ? (c.length > 1 ? c.filter((x) => x !== u!.id) : c) : [...c, u!.id]))}
                  className={cx(
                    "px-3 h-9 rounded-xl border text-sm cursor-pointer",
                    chosen.includes(u!.id) ? "border-brand bg-brand-soft font-medium" : "border-line bg-card text-muted line-through",
                  )}
                >
                  {nameList(childrenOf(u))}
                </button>
              ))}
            </div>
          </Field>
        )}
        {missing.length === 1 && (
          <p className="text-sm text-muted">
            {word} de {nameList(childrenOf(missing[0]))}
          </p>
        )}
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
        ) : picked ? (
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-2xl border border-brand/40 bg-brand-soft/40 p-3">
              <Avatar person={picked} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium truncate">{nameWithNickname(picked)}</span>
                <span className="block text-xs text-muted">{lifeSpan(picked)}</span>
              </span>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setPickedId(undefined)}>
                Escolher outra
              </Button>
              <Button className="flex-1" disabled={m.isPending} onClick={() => done(m.mutateAsync({ ...base, existingId: picked.id })).catch(() => {})}>
                {m.isPending ? "A guardar…" : "Confirmar"}
              </Button>
            </div>
            <ErrorText error={m.error} />
          </div>
        ) : (
          <>
            {onPickInTree && (
              <Button variant="secondary" className="w-full" onClick={() => onPickInTree({ chosen, unionId, exclude })}>
                <Network size={16} /> Escolher na árvore
              </Button>
            )}
            <PersonPicker
              persons={graph.persons.filter((p) => !exclude.includes(p.id))}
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

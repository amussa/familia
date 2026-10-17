import { fullName, lifeSpan, nameWithNickname, shortName, type AuditAction, type Person, type Relation, type TreeGraph } from "@familia/shared";
import { useQuery } from "@tanstack/react-query";
import { Camera, ChevronDown, History, MapPin, Minimize2, MoreHorizontal, Pencil, Pin, Plus, Sparkles, Star, StarOff, Trash2, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { HistoryList } from "../components/History";
import { Button, ErrorText, cx } from "../components/ui";
import { api } from "../lib/api";
import { formatDate } from "../lib/dates";
import { formatWhen } from "../lib/history";
import { relatives } from "../lib/relations";
import { useGraphMutation } from "./dialogs";
import { Avatar } from "./nodes";
import { PersonForm, toFormValues } from "./PersonForm";
import { FactList } from "./facts";
import { RelationDialog } from "./RelationDialog";

export function PersonPanel({
  graph,
  person,
  onClose,
  pinned,
  onPin,
  onSelect,
  onAdd,
  onDescribe,
}: {
  graph: TreeGraph;
  person: Person;
  /** no desktop: minimizar para o resumo compacto */
  onClose: () => void;
  /** só no desktop: fixado = clicar numa pessoa abre logo este painel */
  pinned?: boolean;
  onPin: (on: boolean) => void;
  onSelect: (id: string) => void;
  onAdd: (relation: Relation) => void;
  onDescribe?: () => void;
}) {
  const canEdit = graph.tree.role !== "viewer";
  const [editing, setEditing] = useState(false);
  const treeId = graph.tree.id;
  const rel = relatives(graph, person.id);
  const fileRef = useRef<HTMLInputElement>(null);
  const [showHistory, setShowHistory] = useState(false);
  const history = useQuery({ queryKey: ["history", person.id], queryFn: () => api.personHistory(person.id) });
  // o histórico vem do mais recente para o mais antigo: a criação é o último registo
  const created = history.data?.filter((e) => e.action === "person.create" && e.personId === person.id).at(-1);
  // quem mexeu nos dados, na foto ou nos factos desta pessoa, do mais recente para o mais antigo (cada um uma vez)
  const edits = history.data?.filter((e) => e.personId === person.id && UPDATE_ACTIONS.has(e.action)) ?? [];
  const updaters = [...new Map(edits.map((e) => [e.userId ?? e.userName, e.userName.replace(/\s+/g, " ")])).values()];
  const genderEnding = person.gender === "male" ? "o" : person.gender === "female" ? "a" : "o/a";

  const update = useGraphMutation(treeId, (v: Parameters<typeof api.updatePerson>[1]) => api.updatePerson(person.id, v));
  const photo = useGraphMutation(treeId, (f: File) => api.uploadPhoto(person.id, f));
  const removePhoto = useGraphMutation(treeId, () => api.deletePhoto(person.id));
  const remove = useGraphMutation(treeId, () => api.deletePerson(person.id));
  const [editRel, setEditRel] = useState<{ other: Person; relation: Relation } | null>(null);
  const setRoot = useGraphMutation(treeId, () => api.setRoot(treeId, person.id));
  const clearRoot = useGraphMutation(treeId, () => api.clearRoot(treeId));
  const deleteFact = useGraphMutation(treeId, (id: string) => api.deleteFact(id));
  const facts = graph.facts.filter((f) => f.personId === person.id);
  const error = photo.error ?? remove.error ?? setRoot.error ?? clearRoot.error ?? removePhoto.error ?? deleteFact.error;
  // quem só pode ver não recebe o botão ⋯
  const edit = (relation: Relation) => (canEdit ? (other: Person) => setEditRel({ other, relation }) : undefined);

  return (
    <aside
      className="absolute z-20 bg-card shadow-2xl border-line flex flex-col
        inset-x-0 bottom-0 max-h-[88dvh] rounded-t-3xl border-t pb-[env(safe-area-inset-bottom)]
        md:inset-x-auto md:right-3 md:top-3 md:bottom-3 md:w-[380px] md:max-h-none md:rounded-3xl md:border"
    >
      <div className="flex justify-end gap-1 p-2 pb-0">
        {pinned !== undefined && (
          <button
            onClick={() => onPin(!pinned)}
            className={cx(
              "p-2 rounded-xl cursor-pointer",
              pinned ? "text-brand bg-brand-soft" : "text-muted hover:text-ink hover:bg-ink/5",
            )}
            aria-pressed={pinned}
            aria-label="Fixar aberto"
            title={pinned ? "Fixado: ao clicar numa pessoa abre logo os detalhes. Clique para desafixar." : "Fixar: abrir sempre os detalhes ao clicar numa pessoa"}
          >
            <Pin size={17} className={cx(pinned ? "fill-current" : "rotate-45")} />
          </button>
        )}
        {pinned !== undefined ? (
          <button onClick={onClose} className="p-2 rounded-xl text-muted hover:text-ink hover:bg-ink/5 cursor-pointer" aria-label="Minimizar" title="Minimizar">
            <Minimize2 size={17} />
          </button>
        ) : (
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-ink/5 cursor-pointer" aria-label="Fechar">
            <X size={18} />
          </button>
        )}
      </div>

      <div className="overflow-y-auto px-5 pb-5 space-y-5">
        <div className="flex flex-col items-center text-center gap-2 pt-1">
          <div className="relative">
            <Avatar person={person} size={96} />
            {canEdit && (
              <button
                onClick={() => fileRef.current?.click()}
                className="absolute bottom-0 right-0 p-2 rounded-full bg-brand text-white shadow-md hover:bg-brand/90 cursor-pointer"
                aria-label="Mudar foto"
                title="Mudar foto"
              >
                <Camera size={16} />
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) photo.mutate(f);
                e.target.value = "";
              }}
            />
          </div>
          {photo.isPending && <span className="text-xs text-muted">A carregar foto…</span>}
          <div>
            <h2 className="text-xl font-semibold leading-tight">{nameWithNickname(person)}</h2>
            <p className="text-sm text-muted">{lifeSpan(person)}</p>
            {created && (
              <p className="text-xs text-muted/90 mt-1">
                Adicionad{genderEnding} por {created.userName.replace(/\s+/g, " ")} · {formatWhen(created.createdAt)}
              </p>
            )}
            {updaters.length > 0 && (
              <p className="text-xs text-muted/90 mt-0.5">
                Actualizad{genderEnding} por {listNames(updaters)} · {formatWhen(edits[0].createdAt)}
              </p>
            )}
          </div>
        </div>

        {canEdit && onDescribe && !editing && (
          <Button className="w-full h-12 text-base shadow-md" onClick={onDescribe}>
            <Sparkles size={18} className="shrink-0" /> <span className="truncate">Descrever a família de {shortName(person)}</span>
          </Button>
        )}

        {editing ? (
          <PersonForm
            initial={toFormValues(person)}
            submitLabel="Guardar"
            pending={update.isPending}
            onSubmit={(v) => update.mutateAsync(v).then(() => setEditing(false))}
            footer={
              <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
            }
          />
        ) : (
          <>
            <dl className="text-sm space-y-1.5">
              {(person.birthDate || person.birthPlace) && (
                <Row label="Nascimento">
                  <DateAndPlace date={person.birthDate} place={person.birthPlace} />
                </Row>
              )}
              {(person.deathDate || person.deathPlace) && (
                <Row label="Falecimento">
                  <DateAndPlace date={person.deathDate} place={person.deathPlace} />
                </Row>
              )}
            </dl>
            {facts.length > 0 && (
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted mb-2">Sobre {person.firstName}</h3>
                <FactList
                  facts={facts}
                  onDelete={canEdit ? (f) => confirm(`Apagar «${f.text}»?`) && deleteFact.mutate(f.id) : undefined}
                />
              </section>
            )}
            {person.notes && (
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted mb-2">Outras informações</h3>
                <p className="text-sm whitespace-pre-wrap bg-paper rounded-xl p-3">{person.notes}</p>
              </section>
            )}
            {canEdit && (
              <Button variant="secondary" className="w-full" onClick={() => setEditing(true)}>
                <Pencil size={15} /> Editar dados
              </Button>
            )}
          </>
        )}

        {canEdit && !rel.parentUnion && !rel.ownUnions.length && (
          <p className="text-sm bg-brand-soft text-brand rounded-xl p-3">
            Esta pessoa ainda não tem ligações. Use os botões + abaixo e escolha “Já está na árvore”.
          </p>
        )}

        <Group
          title="Pais"
          people={rel.parents}
          onSelect={onSelect}
          onAdd={canEdit && rel.parents.length < 2 ? () => onAdd("parent") : undefined}
          onEdit={edit("parent")}
        />
        <Group
          title="Cônjuges"
          people={rel.partners}
          onSelect={onSelect}
          onAdd={canEdit ? () => onAdd("partner") : undefined}
          onEdit={edit("partner")}
        />
        <Group title="Filhos" people={rel.children} onSelect={onSelect} onAdd={canEdit ? () => onAdd("child") : undefined} onEdit={edit("child")} />
        <Group title="Irmãos" people={rel.siblings} onSelect={onSelect} onAdd={canEdit ? () => onAdd("sibling") : undefined} onEdit={edit("sibling")} />
        {editRel && (
          <RelationDialog graph={graph} person={person} other={editRel.other} relation={editRel.relation} onClose={() => setEditRel(null)} />
        )}

        <section className="border-t border-line pt-3">
          <button
            onClick={() => setShowHistory((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted cursor-pointer py-1"
          >
            <span className="flex items-center gap-1.5">
              <History size={14} /> Histórico {history.data ? `(${history.data.length})` : ""}
            </span>
            <ChevronDown size={15} className={cx("transition-transform", showHistory && "rotate-180")} />
          </button>
          {showHistory && (
            <div className="mt-3">
              {history.data ? (
                <HistoryList entries={history.data} empty="Sem alterações registadas" />
              ) : (
                <p className="text-sm text-muted">A carregar…</p>
              )}
            </div>
          )}
        </section>

        <ErrorText error={error} />

        {canEdit && (
          <div className="pt-2 border-t border-line space-y-1">
            {graph.tree.rootPersonId !== person.id ? (
              <Button variant="ghost" className="w-full justify-start" onClick={() => setRoot.mutate()}>
                <Star size={15} /> Definir como pessoa principal
              </Button>
            ) : (
              <Button variant="ghost" className="w-full justify-start" onClick={() => clearRoot.mutate()}>
                <StarOff size={15} /> Deixar de ser pessoa principal
              </Button>
            )}
            {person.hasPhoto && (
              <Button variant="ghost" className="w-full justify-start" onClick={() => removePhoto.mutate()}>
                <Camera size={15} /> Remover foto
              </Button>
            )}
            <Button
              variant="danger"
              className="w-full justify-start"
              onClick={() => {
                if (confirm(`Apagar ${fullName(person)} da árvore? Esta ação não pode ser desfeita.`))
                  remove.mutateAsync().then(onClose, () => {});
              }}
            >
              <Trash2 size={15} /> Apagar pessoa
            </Button>
          </div>
        )}
      </div>
    </aside>
  );
}

/** alterações ao registo da própria pessoa (as ligações a outras pessoas ficam no histórico) */
const UPDATE_ACTIONS = new Set<AuditAction>(["person.update", "person.photo", "person.photo.delete", "fact.add", "fact.delete"]);

/** "Ana", "Ana e Rui", "Ana, Rui e Eva", "Ana, Rui, Eva e mais 2" */
function listNames(names: string[], max = 3) {
  if (names.length > max) return `${names.slice(0, max).join(", ")} e mais ${names.length - max}`;
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : names[0];
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} title={title} aria-label={title} className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-ink/5 cursor-pointer">
      {children}
    </button>
  );
}

function Group({
  title,
  people,
  onSelect,
  onAdd,
  onEdit,
}: {
  title: string;
  people: Person[];
  onSelect: (id: string) => void;
  onAdd?: () => void;
  /** abre "corrigir relação"; ausente para quem só pode ver */
  onEdit?: (p: Person) => void;
}) {
  if (!people.length && !onAdd) return null;
  return (
    <section>
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>
        <div className="flex items-center">
          {onAdd && (
            <IconBtn title={`Adicionar a ${title.toLowerCase()}`} onClick={onAdd}>
              <Plus size={15} />
            </IconBtn>
          )}
        </div>
      </div>
      {people.length ? (
        <ul className="-mx-2">
          {people.map((p) => (
            <li key={p.id} className="flex items-center">
              <button onClick={() => onSelect(p.id)} className="flex-1 flex items-center gap-3 px-2 py-1.5 rounded-xl hover:bg-paper text-left cursor-pointer min-w-0">
                <Avatar person={p} size={32} />
                <span className="min-w-0">
                  <span className="block text-sm truncate">{nameWithNickname(p)}</span>
                  <span className="block text-xs text-muted">{lifeSpan(p)}</span>
                </span>
              </button>
              {onEdit && (
                <IconBtn title={`Corrigir ou remover a relação com ${p.firstName}`} onClick={() => onEdit(p)}>
                  <MoreHorizontal size={18} />
                </IconBtn>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted/80">—</p>
      )}
    </section>
  );
}

function DateAndPlace({ date, place }: { date: string | null; place: string | null }) {
  return (
    <span className="inline-flex items-center gap-1 flex-wrap justify-end">
      {date && formatDate(date)}
      {date && place && " · "}
      {place && (
        <span className="inline-flex items-center gap-0.5">
          <MapPin size={13} /> {place}
        </span>
      )}
    </span>
  );
}

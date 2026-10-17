import {
  FACT_LABELS,
  fullName,
  nameWithNickname,
  isNewRef,
  shortName,
  type DescribePlan,
  type Gender,
  type Person,
  type PlanNewPerson,
  type Relation,
  type TreeGraph,
  type UpdateField,
} from "@familia/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, Check, HelpCircle, Heart, PartyPopper, RotateCcw, Sparkles, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DateInput } from "../components/DateInput";
import { MentionTextarea, serializeMentions, type Mention } from "../components/MentionTextarea";
import { Button, ErrorText, Input, Modal, Segmented, cx } from "../components/ui";
import { api } from "../lib/api";
import { useSession } from "../lib/auth";
import { formatDate, parseDate } from "../lib/dates";
import { readDraft, useAutosave } from "../lib/drafts";
import { factIcon } from "./facts";
import { Avatar } from "./nodes";
import { genderOptions } from "./PersonForm";
import { relationWord } from "./RelationDialog";

type Step = "write" | "thinking" | "review" | "done";

interface Draft {
  text: string;
  mentions: Mention[];
}

interface EditablePerson extends PlanNewPerson {
  birthText: string;
  mergeInto: string | null;
}

const thinkingLines = ["A ler a sua história…", "A encontrar as pessoas…", "A ligar pais e filhos…", "A desenhar os ramos…", "Quase pronto…"];

const relationIcon: Record<Relation, ReactNode> = {
  parent: <ArrowUp size={16} />,
  child: <ArrowDown size={16} />,
  partner: <Heart size={16} />,
  sibling: <Users size={16} />,
};

const fieldLabel: Record<UpdateField, string> = {
  firstName: "Nome",
  lastName: "Apelido",
  nickname: "Alcunha",
  gender: "Género",
  birthDate: "Nascimento",
  deathDate: "Falecimento",
  birthPlace: "Local de nascimento",
  deathPlace: "Local de falecimento",
  notes: "Outras informações",
};

/** Frases de arranque que ajudam quem não sabe por onde começar. */
function starters(p: Person) {
  const dele = p.gender === "female" ? "dela" : p.gender === "male" ? "dele" : "dele/dela";
  return [
    `Os pais ${dele} são `,
    "Casou com ",
    "Tem filhos: ",
    `Os irmãos ${dele} são `,
    `Nasceu em `,
    "Trabalhou como ",
    "Viveu em ",
    "Uma história engraçada: ",
  ];
}

export function DescribeDialog({
  graph,
  person,
  onClose,
  onDone,
}: {
  graph: TreeGraph;
  person: Person;
  onClose: () => void;
  /** pessoas a mostrar no fim: a descrita e as novas */
  onDone: (ids: string[]) => void;
}) {
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>("write");
  // o texto fica guardado neste dispositivo enquanto se escreve, por pessoa e por quem escreve
  const draftKey = `descrever:${useSession().data?.user.id ?? ""}:${graph.tree.id}:${person.id}`;
  const [draft] = useState(() => {
    const d = readDraft<Draft>(draftKey);
    return d && typeof d.text === "string" && Array.isArray(d.mentions) ? d : null;
  });
  const [restored, setRestored] = useState(!!draft?.text.trim());
  const [text, setText] = useState(draft?.text ?? "");
  // menção a alguém que entretanto saiu da árvore passa a pessoa nova
  const [mentions, setMentions] = useState<Mention[]>(() =>
    (draft?.mentions ?? []).map((m) => (m.id && !graph.persons.some((p) => p.id === m.id) ? { ...m, id: null } : m)),
  );
  const [plan, setPlan] = useState<DescribePlan | null>(null);
  const [people, setPeople] = useState<EditablePerson[]>([]);
  const [relOn, setRelOn] = useState<boolean[]>([]);
  const [updOn, setUpdOn] = useState<boolean[]>([]);
  const [factOn, setFactOn] = useState<boolean[]>([]);
  const [result, setResult] = useState<{ created: number; linked: number; updated: number; facts: number } | null>(null);
  const [shown, setShown] = useState<string[]>([]);

  const byId = useMemo(() => new Map(graph.persons.map((p) => [p.id, p])), [graph.persons]);
  const sent = serializeMentions(text, mentions);
  const draftValue = useMemo<Draft>(() => ({ text, mentions }), [text, mentions]);
  // gravado na árvore: o rascunho já não faz falta
  useAutosave(draftKey, draftValue, !text.trim() || step === "done");

  const interpret = useMutation({
    mutationFn: () => api.describe(graph.tree.id, person.id, sent),
    onMutate: () => setStep("thinking"),
    onSuccess: (p) => {
      setPlan(p);
      setPeople(p.newPeople.map((n) => ({ ...n, birthText: formatDate(n.birthDate), mergeInto: null })));
      setRelOn(p.relations.map(() => true));
      setUpdOn(p.updates.map(() => true));
      setFactOn(p.facts.map(() => true));
      setStep("review");
    },
    onError: () => setStep("write"),
  });

  const apply = useMutation({
    mutationFn: () => {
      const keepRefs = new Set(people.map((p) => p.ref));
      return api.applyPlan(graph.tree.id, {
        personId: person.id,
        descriptionId: plan!.descriptionId,
        text: sent,
        newPeople: people.map(({ ref, firstName, lastName, nickname, gender, birthText, deathDate, birthPlace, deathPlace, notes, mergeInto }) => ({
          ref,
          firstName: firstName.trim(),
          lastName: lastName?.trim() || null,
          nickname: nickname?.trim() || null,
          gender,
          birthDate: parseDate(birthText) || null,
          deathDate,
          birthPlace,
          deathPlace,
          notes,
          mergeInto,
        })),
        relations: plan!.relations.filter((r, i) => relOn[i] && [r.who, r.of].every((x) => !isNewRef(x) || keepRefs.has(x))),
        updates: plan!.updates.filter((_, i) => updOn[i]),
        facts: plan!.facts.filter((f, i) => factOn[i] && (!isNewRef(f.who) || keepRefs.has(f.who))),
      });
    },
    onSuccess: (r) => {
      qc.setQueryData(["tree", graph.tree.id], r.graph);
      qc.invalidateQueries({ queryKey: ["history"] });
      qc.invalidateQueries({ queryKey: ["activity", graph.tree.id] });
      setResult(r);
      setShown([person.id, ...r.graph.persons.filter((p) => !byId.has(p.id)).map((p) => p.id)]);
      setStep("done");
    },
  });

  // ---------- nomes e géneros (pessoas novas podem ter sido editadas ou fundidas) ----------
  const info = (ref: string): { name: string; gender: Gender; isNew: boolean } => {
    if (isNewRef(ref)) {
      const n = people.find((p) => p.ref === ref);
      if (n?.mergeInto) {
        const e = byId.get(n.mergeInto)!;
        return { name: e.firstName, gender: e.gender, isNew: false };
      }
      return { name: n?.firstName || "?", gender: n?.gender ?? "unknown", isNew: true };
    }
    const e = byId.get(ref);
    return { name: e?.firstName ?? "?", gender: e?.gender ?? "unknown", isNew: false };
  };

  // "Ali é filho de Akil" + "Ali é filho de Sara" → uma só linha "Ali é filho de Akil e Sara"
  const groups = useMemo(() => {
    const map = new Map<string, number[]>();
    plan?.relations.forEach((r, i) => {
      const key = r.is === "child" || r.is === "parent" ? `${r.who}|${r.is}` : `${i}`;
      map.set(key, [...(map.get(key) ?? []), i]);
    });
    return [...map.values()];
  }, [plan]);

  const selectedCount =
    relOn.filter(Boolean).length + updOn.filter(Boolean).length + factOn.filter(Boolean).length + people.filter((p) => !p.mergeInto).length;
  const p1 = shortName(person);

  return (
    <Modal
      title={
        step === "review" ? (
          "Confirme, por favor"
        ) : step === "done" ? (
          "Pronto!"
        ) : (
          <span className="flex items-center gap-2">
            <Sparkles size={18} className="text-brand" /> A família de {p1}
          </span>
        )
      }
      onClose={onClose}
    >
      {step === "write" && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Avatar person={person} size={44} />
            <p className="text-sm text-muted">
              Conte, por palavras suas, quem é a família de <strong className="text-ink">{fullName(person)}</strong> e como foi a vida
              de cada um. Escreva{" "}
              <strong className="text-ink">@</strong> para escolher alguém que já está na árvore.
            </p>
          </div>
          {restored && text && (
            <div className="flex items-center gap-2 rounded-2xl bg-brand-soft text-brand px-3 py-2 text-sm">
              <RotateCcw size={16} className="shrink-0" />
              <span className="flex-1">Recuperámos o texto que tinha deixado a meio.</span>
              <button
                type="button"
                onClick={() => {
                  setText("");
                  setMentions([]);
                  setRestored(false);
                }}
                className="shrink-0 font-medium underline underline-offset-2 cursor-pointer"
              >
                Começar de novo
              </button>
            </div>
          )}
          <MentionTextarea
            value={text}
            onChange={setText}
            mentions={mentions}
            onMentionsChange={setMentions}
            persons={graph.persons}
            placeholder={`Ex.: Os pais ${person.gender === "female" ? "dela" : "dele"} são o Daniel e a Sara. Nasceu na Beira, foi professor e jogava futebol. Casou com a Nadia e têm dois filhos, o Adam e a Mariam.`}
          />
          {!text && (
            <div className="flex flex-wrap gap-2">
              {starters(person).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setText((t) => (t ? `${t} ${s}` : s))}
                  className="rounded-full border border-line bg-card px-3 py-1.5 text-sm text-muted hover:text-ink hover:border-brand/40 cursor-pointer"
                >
                  {s.trim()}…
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-muted">🎤 Também pode ditar com o microfone do teclado do telemóvel.</p>
          {text.trim() && (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Check size={13} className="shrink-0" /> Vai ficando guardado neste dispositivo: se fechar, o texto continua aqui quando voltar.
            </p>
          )}
          <ErrorText error={interpret.error} />
          <Button className="w-full h-12 text-base" disabled={text.trim().length < 3} onClick={() => interpret.mutate()}>
            <Sparkles size={18} /> Continuar
          </Button>
        </div>
      )}

      {step === "thinking" && <Thinking />}

      {step === "review" && plan && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-brand-soft text-brand p-3 text-sm flex gap-2">
            <Sparkles size={18} className="shrink-0 mt-0.5" />
            <p>{plan.summary}</p>
          </div>

          {people.length > 0 && (
            <Section title={`Pessoas novas (${people.filter((p) => !p.mergeInto).length})`}>
              {people.map((n, i) => (
                <NewPersonCard
                  key={n.ref}
                  value={n}
                  match={n.possibleMatch ? byId.get(n.possibleMatch) : undefined}
                  persons={graph.persons}
                  onChange={(v) => setPeople((ps) => ps.map((p, j) => (j === i ? v : p)))}
                />
              ))}
            </Section>
          )}

          {plan.relations.length > 0 && (
            <Section title="Relações">
              {groups.map((idx) => {
                const r = plan.relations[idx[0]];
                const who = info(r.who);
                const ofs = idx.map((i) => info(plan.relations[i].of).name);
                const on = idx.every((i) => relOn[i]);
                return (
                  <CheckRow
                    key={idx.join()}
                    on={on}
                    onToggle={() => setRelOn((s) => s.map((v, i) => (idx.includes(i) ? !on : v)))}
                    icon={relationIcon[r.is]}
                  >
                    <strong>{who.name}</strong> é {relationWord(r.is, who.gender)} de <strong>{ofs.join(" e ")}</strong>
                  </CheckRow>
                );
              })}
            </Section>
          )}

          {plan.updates.length > 0 && (
            <Section title="Dados a atualizar">
              {plan.updates.map((u, i) => (
                <CheckRow key={i} on={updOn[i]} onToggle={() => setUpdOn((s) => s.map((v, j) => (j === i ? !v : v)))} icon={<Check size={16} />}>
                  <strong>{byId.get(u.personId)?.firstName}</strong> · {fieldLabel[u.field]}:{" "}
                  {u.field === "birthDate" || u.field === "deathDate" ? formatDate(u.value) : (u.value ?? "—")}
                </CheckRow>
              ))}
            </Section>
          )}

          {plan.facts.length > 0 && (
            <Section title="Sobre as pessoas">
              {plan.facts.map((f, i) => (
                <CheckRow key={i} on={factOn[i]} onToggle={() => setFactOn((s) => s.map((v, j) => (j === i ? !v : v)))} icon={factIcon[f.kind]}>
                  <span className="block text-xs text-muted">
                    {info(f.who).name} · {FACT_LABELS[f.kind]}
                  </span>
                  {f.text}
                  {(f.period || f.place) && <span className="text-muted"> ({[f.period, f.place].filter(Boolean).join(", ")})</span>}
                </CheckRow>
              ))}
            </Section>
          )}

          {plan.doubts.length > 0 && (
            <div className="rounded-2xl bg-warn-soft border border-warn/30 p-3 space-y-1.5">
              <p className="flex items-center gap-1.5 text-sm font-medium text-warn">
                <HelpCircle size={16} /> Ficou por esclarecer
              </p>
              <ul className="text-sm text-warn/90 list-disc pl-5 space-y-1">
                {plan.doubts.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
              <p className="text-xs text-warn/70">Pode voltar ao texto e acrescentar, ou confirmar o resto já.</p>
            </div>
          )}

          {!plan.relations.length && !plan.newPeople.length && !plan.updates.length && !plan.facts.length && (
            <p className="text-sm text-muted">Não encontrei relações para criar. Experimente escrever de outra forma.</p>
          )}

          <ErrorText error={apply.error} />
          <div className="flex gap-2 sticky bottom-0 bg-card pt-2">
            <Button variant="secondary" onClick={() => setStep("write")} disabled={apply.isPending}>
              <ArrowLeft size={16} /> Texto
            </Button>
            <Button className="flex-1 h-12 text-base" onClick={() => apply.mutate()} disabled={apply.isPending || !selectedCount}>
              {apply.isPending ? "A gravar…" : (
                <>
                  <Check size={18} /> Confirmar
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {step === "done" && result && (
        <div className="text-center space-y-4 py-4">
          <div className="mx-auto w-16 h-16 rounded-full bg-brand-soft text-brand grid place-items-center animate-bounce">
            <PartyPopper size={30} />
          </div>
          <p className="text-lg font-semibold">A família de {p1} cresceu!</p>
          <p className="text-sm text-muted">
            {[
              result.created && `${result.created} ${result.created === 1 ? "pessoa nova" : "pessoas novas"}`,
              result.linked && `${result.linked} ${result.linked === 1 ? "ligação" : "ligações"}`,
              result.updated && `${result.updated} ${result.updated === 1 ? "dado atualizado" : "dados atualizados"}`,
              result.facts && `${result.facts} ${result.facts === 1 ? "facto" : "factos"}`,
            ]
              .filter(Boolean)
              .join(" · ") || "Nada mudou — já estava tudo na árvore."}
          </p>
          <Button
            className="w-full h-12 text-base"
            onClick={() => {
              onDone(shown);
              onClose();
            }}
          >
            Ver na árvore
          </Button>
        </div>
      )}
    </Modal>
  );
}

function Thinking() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => Math.min(n + 1, thinkingLines.length - 1)), 3000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="py-10 flex flex-col items-center gap-4 text-center">
      <div className="relative w-16 h-16">
        <div className="absolute inset-0 rounded-full bg-brand-soft animate-ping" />
        <div className="relative w-16 h-16 rounded-full bg-brand text-white grid place-items-center">
          <Sparkles size={28} />
        </div>
      </div>
      <p className="text-base font-medium">{thinkingLines[i]}</p>
      <p className="text-xs text-muted">Costuma demorar 10 a 20 segundos.</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </section>
  );
}

function CheckRow({ on, onToggle, icon, children }: { on: boolean; onToggle: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cx(
        "w-full flex items-center gap-3 rounded-2xl border p-3 text-left text-sm transition-colors cursor-pointer",
        on ? "border-brand/40 bg-card" : "border-line bg-paper text-muted line-through",
      )}
    >
      <span className={cx("w-8 h-8 shrink-0 rounded-full grid place-items-center", on ? "bg-brand-soft text-brand" : "bg-ink/5")}>{icon}</span>
      <span className="flex-1">{children}</span>
      <span className={cx("w-6 h-6 shrink-0 rounded-md border-2 grid place-items-center", on ? "bg-brand border-brand text-white" : "border-line")}>
        {on && <Check size={14} strokeWidth={3} />}
      </span>
    </button>
  );
}

function NewPersonCard({
  value: n,
  match,
  persons,
  onChange,
}: {
  value: EditablePerson;
  match?: Person;
  persons: Person[];
  onChange: (v: EditablePerson) => void;
}) {
  const [editing, setEditing] = useState(false);
  const merged = n.mergeInto ? persons.find((p) => p.id === n.mergeInto) : undefined;
  const genderWord = { male: "homem", female: "mulher", unknown: "" }[n.gender];
  const details = [genderWord, n.birthText && `n. ${n.birthText}`].filter(Boolean).join(" · ");

  if (merged)
    return (
      <div className="rounded-2xl border border-line bg-paper p-3 flex items-center gap-3">
        <Avatar person={merged} size={36} />
        <p className="flex-1 text-sm">
          <strong>{n.firstName}</strong> é <strong>{fullName(merged)}</strong>, que já está na árvore.
        </p>
        <button type="button" onClick={() => onChange({ ...n, mergeInto: null })} className="text-sm text-brand cursor-pointer">
          Desfazer
        </button>
      </div>
    );

  return (
    <div className="rounded-2xl border border-dashed border-danger/30 bg-danger-soft/40 p-3 space-y-3">
      <div className="flex items-center gap-3">
        <span className="w-9 h-9 shrink-0 rounded-full bg-danger-soft text-danger grid place-items-center">
          <UserPlus size={17} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold truncate">{nameWithNickname(n).trim() || "Sem nome"}</p>
          {details && <p className="text-xs text-muted">{details}</p>}
        </div>
        <button type="button" onClick={() => setEditing((v) => !v)} className="text-sm text-brand font-medium cursor-pointer px-2 py-1">
          {editing ? "Fechar" : "Editar"}
        </button>
      </div>

      {match && (
        <div className="flex items-center gap-2 text-sm bg-card rounded-xl border border-line p-2">
          <span className="flex-1">
            Será <strong>{fullName(match)}</strong>, que já está na árvore?
          </span>
          <Button variant="secondary" className="h-9 px-3" onClick={() => onChange({ ...n, mergeInto: match.id })}>
            Sim, é
          </Button>
        </div>
      )}

      {editing && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Input value={n.firstName} onChange={(e) => onChange({ ...n, firstName: e.target.value })} placeholder="Nome" aria-label="Nome" />
            <Input value={n.lastName ?? ""} onChange={(e) => onChange({ ...n, lastName: e.target.value })} placeholder="Apelido" aria-label="Apelido" />
          </div>
          <Input value={n.nickname ?? ""} onChange={(e) => onChange({ ...n, nickname: e.target.value })} placeholder="Alcunha (opcional)" aria-label="Alcunha" />
          <Segmented value={n.gender} onChange={(g) => onChange({ ...n, gender: g })} options={genderOptions} />
          <DateInput value={n.birthText} onChange={(v) => onChange({ ...n, birthText: v })} placeholder="Nascimento (opcional)" />
          <label className="block text-xs text-muted">
            Ou é alguém que já está na árvore:
            <select
              value=""
              onChange={(e) => e.target.value && onChange({ ...n, mergeInto: e.target.value })}
              className="mt-1 w-full h-10 rounded-xl border border-line bg-card px-2 text-base sm:text-sm"
            >
              <option value="">Não — é uma pessoa nova</option>
              {[...persons]
                .sort((a, b) => fullName(a).localeCompare(fullName(b)))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p)}
                  </option>
                ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

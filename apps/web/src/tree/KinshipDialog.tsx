import { lifeSpan, nameWithNickname, shortName, type Person, type TreeGraph } from "@familia/shared";
import { ArrowLeftRight, Heart, MapPinned, Users } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Button, Modal, cx } from "../components/ui";
import { kinship, moveWord, pathPersons, type Connector, type Kinship } from "../lib/kinship";
import { PersonPicker } from "./dialogs";
import { Avatar } from "./nodes";

/** As duas pessoas escolhidas e se se vê só a ligação de sangue. */
export interface KinshipPick {
  a: string | null;
  b: string | null;
  blood: boolean;
}

/** Laços: como duas pessoas são família, quem as liga e o caminho de uma à outra. */
export function KinshipDialog({
  graph,
  initial,
  onChange,
  onClose,
  onShow,
}: {
  graph: TreeGraph;
  initial: KinshipPick;
  onChange: (v: KinshipPick) => void;
  onClose: () => void;
  /** mostrar o caminho na árvore */
  onShow: (v: KinshipPick) => void;
}) {
  const byId = useMemo(() => new Map(graph.persons.map((p) => [p.id, p])), [graph.persons]);
  const valid = (id: string | null) => (id && byId.has(id) ? id : null);
  const [pick, setPickState] = useState<KinshipPick>(() => ({ ...initial, a: valid(initial.a), b: valid(initial.b) }));
  const [picking, setPicking] = useState<"a" | "b" | null>(() => (!valid(initial.a) ? "a" : !valid(initial.b) ? "b" : null));
  const setPick = (v: KinshipPick) => {
    setPickState(v);
    onChange(v);
  };

  const { a, b } = pick;
  const main = useMemo(() => (a && b ? kinship(graph, a, b) : null), [graph, a, b]);
  // ligados pelo casamento, mas também de sangue (mais afastados)?
  const blood = useMemo(() => (a && b && main?.marriages ? kinship(graph, a, b, true) : null), [graph, a, b, main]);
  const shown = pick.blood && blood ? blood : main;
  const A = a ? byId.get(a) : undefined;
  const B = b ? byId.get(b) : undefined;

  return (
    <Modal title="Laços de família" onClose={onClose} width="max-w-lg">
      {picking ? (
        <div className="space-y-2">
          <p className="text-sm text-muted">
            {picking === "a" ? "Escolha a primeira pessoa" : `Como é que ${A ? shortName(A) : "esta pessoa"} é família de…`}
          </p>
          <PersonPicker
            persons={graph.persons.filter((p) => p.id !== (picking === "a" ? b : a))}
            onPick={(p) => {
              const next = { ...pick, [picking]: p.id, blood: false };
              setPick(next);
              setPicking(picking === "a" && !next.b ? "b" : null);
            }}
          />
          {(picking === "a" ? A : B) && (
            <Button variant="ghost" className="w-full" onClick={() => setPicking(null)}>
              Cancelar
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-2">
            <Slot person={A} onClick={() => setPicking("a")} />
            <button
              onClick={() => setPick({ ...pick, a: b, b: a })}
              className="h-9 w-9 shrink-0 grid place-items-center rounded-xl text-muted hover:text-ink hover:bg-ink/5 cursor-pointer"
              title="Trocar"
              aria-label="Trocar as duas pessoas"
            >
              <ArrowLeftRight size={16} />
            </button>
            <Slot person={B} onClick={() => setPicking("b")} />
          </div>

          {A && B && !shown && (
            <div className="rounded-2xl bg-paper p-4 text-sm text-center">
              <p className="font-medium">Não encontrámos ligação entre {shortName(A)} e {shortName(B)}.</p>
              <p className="text-muted mt-1">Talvez falte na árvore alguém que os liga.</p>
            </div>
          )}

          {A && B && shown && (
            <Result
              k={shown}
              A={A}
              B={B}
              byId={byId}
              other={
                blood &&
                (pick.blood ? (
                  <button onClick={() => setPick({ ...pick, blood: false })} className="underline underline-offset-2 cursor-pointer">
                    Ver a ligação mais próxima, pelo casamento
                  </button>
                ) : (
                  <button onClick={() => setPick({ ...pick, blood: true })} className="underline underline-offset-2 cursor-pointer">
                    Também são família de sangue: {shortName(B)} é {blood.bToA} de {shortName(A)}
                  </button>
                ))
              }
            />
          )}

          {A && B && shown && (
            <Button className="w-full" onClick={() => onShow(pick)}>
              <MapPinned size={17} /> Mostrar na árvore
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}

function Slot({ person, onClick }: { person?: Person; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex-1 min-w-0 flex items-center gap-2 rounded-2xl border border-line p-2 hover:bg-paper text-left cursor-pointer"
      title="Mudar"
    >
      {person ? (
        <>
          <Avatar person={person} size={36} />
          <span className="min-w-0">
            <span className="block text-sm font-medium leading-tight truncate">{person.firstName}</span>
            <span className="block text-xs text-muted leading-tight truncate">{person.lastName ?? lifeSpan(person)}</span>
          </span>
        </>
      ) : (
        <span className="text-sm text-muted px-1 py-2">Escolher…</span>
      )}
    </button>
  );
}

function Result({ k, A, B, byId, other }: { k: Kinship; A: Person; B: Person; byId: Map<string, Person>; other: ReactNode }) {
  const name = (id: string) => byId.get(id)?.firstName ?? "?";
  const people = pathPersons(k).map((id) => byId.get(id)!).filter(Boolean);
  return (
    <>
      <section className="rounded-2xl bg-brand-soft p-4 text-center space-y-1.5">
        <p className="text-lg leading-snug">
          <b>{shortName(B)}</b> é <span className="font-semibold text-brand">{k.bToA}</span> de <b>{shortName(A)}</b>
        </p>
        <p className="text-sm text-ink/70">
          {shortName(A)} é {k.aToB} de {shortName(B)}
        </p>
        <div className="flex justify-center gap-1.5 pt-1">
          {k.degree !== null ? <Chip>Parentes de sangue · {k.degree}.º grau</Chip> : <Chip>Família pelo casamento</Chip>}
        </div>
        {other && <p className="text-xs text-muted pt-1">{other}</p>}
      </section>

      <p className="text-sm leading-relaxed">{k.story}</p>

      {k.connectors.length > 0 && (
        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted mb-2">Quem os liga</h3>
          <ul className="space-y-2">
            {k.connectors.map((c, i) => (
              <li key={i} className="flex items-center gap-3 rounded-2xl border border-line p-2.5">
                <span className="w-8 h-8 shrink-0 grid place-items-center rounded-full bg-paper text-muted">
                  {c.kind === "marriage" ? <Heart size={15} /> : <Users size={15} />}
                </span>
                <span className="flex-1 min-w-0 text-sm">
                  <span className="block text-xs text-muted">{connectorLabel(c, k, name)}</span>
                  <span className="block font-medium truncate">{c.ids.map(name).join(" e ")}</span>
                </span>
                <span className="flex gap-1 shrink-0">
                  {c.ids.map((id) => byId.get(id)).filter(Boolean).map((p) => (
                    <Avatar key={p!.id} person={p!} size={30} />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted mb-2">O caminho</h3>
        <ol>
          {people.map((p, i) => {
            const step = i > 0 ? k.steps[i - 1] : null;
            const end = i === 0 || i === people.length - 1;
            return (
              <li key={`${p.id}-${i}`} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className={cx("rounded-full", end && "ring-2 ring-brand ring-offset-2 ring-offset-card")}>
                    <Avatar person={p} size={36} />
                  </span>
                  {i < people.length - 1 && (
                    <span className={cx("w-0.5 flex-1 min-h-3 my-1", k.steps[i].move === "spouse" ? "bg-female/50" : "bg-brand/40")} />
                  )}
                </div>
                <div className="min-w-0 pb-3 pt-0.5">
                  <div className={cx("text-sm truncate", end ? "font-semibold" : "font-medium")}>{nameWithNickname(p)}</div>
                  <div className="text-xs text-muted">
                    {step ? (
                      <>
                        {step.move === "spouse" && <Heart size={11} className="inline -mt-0.5 mr-1 text-female" />}
                        {moveWord(step.move, p.gender)} de {name(step.from)}
                      </>
                    ) : (
                      lifeSpan(p)
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}

function connectorLabel(c: Connector, k: Kinship, name: (id: string) => string) {
  if (c.kind === "marriage") return "Casamento de";
  const [x, y] = c.between;
  const who = x === k.a && y === k.b ? "Os dois" : `${name(x)} e ${name(y)}`;
  if (c.kind === "siblings") return `${who} ligam-se pelos irmãos`;
  return `${who} descendem de`;
}

function Chip({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-full bg-card/80 px-2.5 py-0.5 text-xs text-ink/80">{children}</span>;
}

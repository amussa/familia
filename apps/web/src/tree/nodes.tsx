import { lifeSpan, nameUnknown, nameWithNickname, type Gender, type Person, type Relation } from "@familia/shared";
import { Handle, Position, useStore, type Node, type NodeProps } from "@xyflow/react";
import { Plus, Star } from "lucide-react";
import { createContext, memo, useContext, useLayoutEffect, useRef, useState } from "react";
import { cx } from "../components/ui";
import { photoUrl } from "../lib/api";
import { PERSON_H, PERSON_W, UNION_SIZE } from "./layout";
import { LinesNode } from "./edges";

export interface TreeActions {
  /** botões + à volta do cartão (desktop); no telemóvel há a barra de ações */
  inlineAdd: boolean;
  rootId: string | null;
  onAdd: (personId: string, relation: Relation) => void;
}
export const TreeActionsContext = createContext<TreeActions>({
  inlineAdd: false,
  rootId: null,
  onAdd: () => {},
});

export type PersonNodeType = Node<{ person: Person; isolated?: boolean }, "person">;
export type UnionNodeType = Node<Record<string, never>, "union">;
export type MissingNodeType = Node<{ gender: Gender }, "missing">;

const genderStyle = {
  male: { ring: "bg-male-soft text-male", bar: "bg-male" },
  female: { ring: "bg-female-soft text-female", bar: "bg-female" },
  unknown: { ring: "bg-unknown-soft text-unknown", bar: "bg-unknown" },
} as const;

function initials(p: Person) {
  return [p.firstName, p.lastName]
    .filter(Boolean)
    .map((s) => s!.trim()[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** Lembrete: "?" em vez das iniciais quando falta o nome ou o género. */
export function Avatar({ person, size = 48 }: { person: Person; size?: number }) {
  const g = genderStyle[person.gender];
  const unknown = nameUnknown(person) || person.gender === "unknown";
  return person.hasPhoto ? (
    <img
      src={photoUrl(person)}
      alt=""
      draggable={false}
      className="rounded-full object-cover shrink-0 bg-paper"
      style={{ width: size, height: size }}
    />
  ) : (
    <div
      className={cx("rounded-full grid place-items-center font-semibold shrink-0", g.ring)}
      style={{ width: size, height: size, fontSize: size * (unknown ? 0.46 : 0.36) }}
    >
      {unknown ? "?" : initials(person)}
    </div>
  );
}

const addButtons: { relation: Relation; label: string; className: string }[] = [
  { relation: "parent", label: "Pai / mãe", className: "left-1/2 -translate-x-1/2 -top-12" },
  { relation: "child", label: "Filho/a", className: "left-1/2 -translate-x-1/2 -bottom-12" },
  { relation: "partner", label: "Cônjuge", className: "top-1/2 -translate-y-1/2 -right-3 translate-x-full" },
  { relation: "sibling", label: "Irmão/ã", className: "top-1/2 -translate-y-1/2 -left-3 -translate-x-full" },
];

/**
 * Pormenor dos cartões consoante o zoom. De longe o texto pequeno já não se lê e só torna o arrasto
 * lento no telemóvel (centenas de cartões com foto, nome e datas desenhados a cada movimento):
 * - "full": o cartão todo;
 * - "name": só o nome e o apelido, em letra grande, que ainda se lê a esta distância;
 * - "first": de mais longe ainda, o cartão na cor do género (a mostrar a forma da família) só com o nome
 *   próprio, na maior letra que cabe no cartão, para se saber quem é quem com a árvore toda à vista.
 * O cartão tem sempre o mesmo tamanho, por isso as linhas não mudam.
 */
type Detail = "full" | "name" | "first";
const detailFor = (zoom: number): Detail => (zoom >= 0.45 ? "full" : zoom >= 0.25 ? "name" : "first");
// devolve uma palavra: os cartões só voltam a ser desenhados quando o zoom passa um limite
const useDetail = () => useStore((s) => detailFor(s.transform[2]));

/**
 * O nome próprio de longe, na maior letra que cabe no cartão (até 56 px; 176 px de largura: o espaço do
 * texto menos a margem grossa do cartão selecionado). Quando o nome todo só cabe em letra pequena demais
 * para se ler (abaixo de 36 px, p.ex. o nome completo escrito no nome próprio), fica só a primeira palavra.
 */
const FIRST_MAX = 56;
const FIRST_WHOLE = 36;
const FIRST_MIN = 30;
const FIRST_WIDTH = PERSON_W - 40;
const firstLabels = new Map<string, { text: string; size: number }>();
let measure: CanvasRenderingContext2D | null | undefined;
function fitSize(text: string) {
  if (measure === undefined) {
    measure = document.createElement("canvas").getContext("2d");
    if (measure) measure.font = `600 100px ${getComputedStyle(document.body).fontFamily}`;
    if (!measure?.font.includes("100px")) measure = null;
  }
  // sem medida (não devia acontecer), a largura média de uma letra; o "truncate" apanha o que passar
  const width = measure ? measure.measureText(text).width / 100 : text.length * 0.62;
  return Math.min(FIRST_MAX, Math.floor(FIRST_WIDTH / width));
}
function firstLabel(firstName: string) {
  let label = firstLabels.get(firstName);
  if (!label) {
    let text = firstName.trim();
    let size = fitSize(text);
    const word = text.split(/\s+/)[0];
    if (size < FIRST_WHOLE && word !== text) {
      text = word;
      size = fitSize(word);
    }
    label = { text, size: Math.max(FIRST_MIN, size) };
    firstLabels.set(firstName, label);
  }
  return label;
}

export const PersonNode = memo(function PersonNode({ data, selected }: NodeProps<PersonNodeType>) {
  const { inlineAdd, rootId, onAdd } = useContext(TreeActionsContext);
  const p = data.person;
  const g = genderStyle[p.gender];
  // alcunha ao lado do nome; se não couber, desce para a linha das datas em vez de ficar cortada
  const nameRef = useRef<HTMLDivElement>(null);
  const [nickBelow, setNickBelow] = useState(false);
  useLayoutEffect(() => setNickBelow(false), [p.firstName, p.nickname]);
  useLayoutEffect(() => {
    const el = nameRef.current;
    if (el && p.nickname && !nickBelow && el.scrollWidth > el.clientWidth) setNickBelow(true);
  });
  const nick = p.nickname && `“${p.nickname}”`;
  const isRoot = rootId === p.id;
  const detail = useDetail();
  const full = detail === "full";

  return (
    <div className="relative" style={{ width: PERSON_W, height: PERSON_H }}>
      <Handle type="target" id="t" position={Position.Top} isConnectable={false} />
      <div
        className={cx(
          "h-full flex items-center gap-3 pl-3 pr-3 overflow-hidden relative cursor-pointer",
          full ? "bg-card rounded-2xl border transition-shadow" : cx(detail === "first" ? g.ring : "bg-card", "rounded-lg", selected ? "border-4" : "border-0"),
          !selected
            ? cx("border-line", full && "md:shadow-sm md:hover:shadow-md")
            : full
              ? "border-brand shadow-[0_0_0_3px_rgba(47,107,79,0.18)] shadow-md"
              : "border-brand border-4",
          (data.isolated || nameUnknown(p)) && !selected && "border-dashed border-muted/60",
        )}
      >
        <div className={cx("absolute left-0 top-0 bottom-0", full ? "w-1" : "w-2", g.bar)} />
        {detail === "name" && (
          <div className={cx("min-w-0 flex-1 pl-2", isRoot && "pr-6")}>
            <div className={cx("font-semibold text-[28px] leading-tight truncate", nameUnknown(p) && "text-ink/60")}>{nameUnknown(p) ? "?" : p.firstName}</div>
            {p.lastName && <div className="text-[22px] leading-tight truncate text-ink/80">{p.lastName}</div>}
          </div>
        )}
        {detail === "name" && isRoot && <Star size={22} className="absolute top-2 right-2 text-amber-500 fill-amber-400" aria-label="Pessoa principal" />}
        {detail === "first" &&
          (nameUnknown(p) ? (
            <div className="pl-2 font-semibold leading-[1.1] text-ink/60" style={{ fontSize: FIRST_MAX }}>?</div>
          ) : (
            <div className="min-w-0 flex-1 pl-2 font-semibold leading-[1.1] truncate text-ink" style={{ fontSize: firstLabel(p.firstName).size }}>
              {firstLabel(p.firstName).text}
            </div>
          ))}
        {full && (
          <>
            <Avatar person={p} />
            <div className={cx("min-w-0 flex-1", isRoot && "pr-2.5")} title={nameWithNickname(p)}>
              <div ref={nameRef} className="font-semibold text-[15px] leading-tight truncate">
                {nameUnknown(p) ? <span className="font-normal italic text-[13px] text-ink/60">Nome desconhecido</span> : p.firstName}
                {nick && !nickBelow && <span className="font-normal text-ink/70"> {nick}</span>}
              </div>
              {p.lastName && <div className="text-sm leading-tight truncate text-ink/80">{p.lastName}</div>}
              <div className="text-xs text-muted mt-0.5 truncate">
                {nick && nickBelow && <span className="text-ink/70">{nick}{lifeSpan(p) && " · "}</span>}
                {p.deathDate && "† "}
                {lifeSpan(p)}
              </div>
            </div>
            {isRoot && <Star size={14} className="absolute top-2 right-2 text-amber-500 fill-amber-400" aria-label="Pessoa principal" />}
          </>
        )}
      </div>
      <Handle type="source" id="b" position={Position.Bottom} isConnectable={false} />
      {data.isolated && full && (
        <div className="absolute -top-2.5 left-4 px-2 rounded-full bg-paper border border-dashed border-muted/60 text-[10px] leading-4 text-muted">
          sem ligação
        </div>
      )}

      {selected && inlineAdd &&
        addButtons.map((b) => (
          <button
            key={b.relation}
            onClick={(e) => {
              e.stopPropagation();
              onAdd(p.id, b.relation);
            }}
            className={cx(
              "nodrag nopan absolute z-10 flex items-center gap-1 whitespace-nowrap rounded-full bg-brand text-white text-xs font-medium pl-2 pr-3 h-8 shadow-md hover:bg-brand/90 hover:scale-105 transition-transform cursor-pointer",
              b.className,
            )}
          >
            <Plus size={14} strokeWidth={2.5} />
            {b.label}
          </button>
        ))}
    </div>
  );
});

export const UnionNode = memo(function UnionNode() {
  return (
    <div className="rounded-full bg-edge border-2 border-paper" style={{ width: UNION_SIZE, height: UNION_SIZE }}>
      <Handle type="target" id="t" position={Position.Top} isConnectable={false} className="!opacity-0 !w-1 !h-1 !min-w-0 !min-h-0" />
      <Handle type="source" id="b" position={Position.Bottom} isConnectable={false} className="!opacity-0 !w-1 !h-1 !min-w-0 !min-h-0" />
    </div>
  );
});

export const missingLabel: Record<Gender, string> = { male: "Pai", female: "Mãe", unknown: "Pai ou mãe" };

export function MissingAvatar({ gender, size = 48 }: { gender: Gender; size?: number }) {
  return (
    <div className={cx("rounded-full grid place-items-center font-semibold shrink-0", genderStyle[gender].ring)} style={{ width: size, height: size, fontSize: size * 0.46 }}>
      ?
    </div>
  );
}

/** Pai ou mãe em falta: um "?" no lugar de quem falta, como lembrete (tocar mostra a relação). */
export const MissingNode = memo(function MissingNode({ data, selected }: NodeProps<MissingNodeType>) {
  const detail = useDetail();
  return (
    <div className="relative" style={{ width: PERSON_W, height: PERSON_H }}>
      <Handle type="target" id="t" position={Position.Top} isConnectable={false} />
      <div
        className={cx(
          "h-full flex items-center gap-3 pl-3 pr-3 overflow-hidden relative cursor-pointer",
          detail === "full" ? "rounded-2xl border border-dashed transition-shadow" : cx("rounded-lg", selected ? "border-4" : "border-0"),
          !selected
            ? cx("bg-card/60 border-muted/70", detail === "full" && "md:hover:shadow-md")
            : detail === "full"
              ? "bg-card border-brand shadow-[0_0_0_3px_rgba(47,107,79,0.18)] shadow-md"
              : "bg-card border-brand border-4",
        )}
      >
        <div className={cx("absolute left-0 top-0 bottom-0 opacity-50", detail === "full" ? "w-1" : "w-2", genderStyle[data.gender].bar)} />
        {detail === "name" && <div className="pl-2 font-semibold text-[28px] leading-tight text-ink/60">?</div>}
        {detail === "first" && <div className="pl-2 font-semibold leading-[1.1] text-ink/60" style={{ fontSize: FIRST_MAX }}>?</div>}
        {detail === "full" && (
          <>
            <MissingAvatar gender={data.gender} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[15px] leading-tight text-ink/70">{missingLabel[data.gender]}</div>
              <div className="text-xs text-muted mt-0.5">em falta</div>
            </div>
          </>
        )}
      </div>
      <Handle type="source" id="b" position={Position.Bottom} isConnectable={false} />
    </div>
  );
});

/** Moldura de um casal desenhado na vertical (ensaio de formatos). */
export const FrameNode = memo(function FrameNode({ data }: NodeProps<Node<{ w: number; h: number }, "frame">>) {
  return <div className="rounded-[22px] border-2 border-brand/25 bg-brand-soft/40" style={{ width: data.w, height: data.h }} />;
});

export const nodeTypes = { person: PersonNode, union: UnionNode, frame: FrameNode, missing: MissingNode, lines: LinesNode };

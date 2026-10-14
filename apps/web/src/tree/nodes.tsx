import { fullName, lifeSpan, type Person, type Relation } from "@familia/shared";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { Plus, Star } from "lucide-react";
import { createContext, memo, useContext } from "react";
import { cx } from "../components/ui";
import { photoUrl } from "../lib/api";
import { PERSON_H, PERSON_W, UNION_SIZE } from "./layout";

export interface TreeActions {
  canEdit: boolean;
  /** botões + à volta do cartão (desktop); no telemóvel há a barra de ações */
  inlineAdd: boolean;
  rootId: string | null;
  onAdd: (personId: string, relation: Relation) => void;
}
export const TreeActionsContext = createContext<TreeActions>({
  canEdit: false,
  inlineAdd: false,
  rootId: null,
  onAdd: () => {},
});

export type PersonNodeType = Node<{ person: Person; isolated?: boolean }, "person">;
export type UnionNodeType = Node<Record<string, never>, "union">;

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

export function Avatar({ person, size = 48 }: { person: Person; size?: number }) {
  const g = genderStyle[person.gender];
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
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials(person)}
    </div>
  );
}

const addButtons: { relation: Relation; label: string; className: string }[] = [
  { relation: "parent", label: "Pai / mãe", className: "left-1/2 -translate-x-1/2 -top-12" },
  { relation: "child", label: "Filho/a", className: "left-1/2 -translate-x-1/2 -bottom-12" },
  { relation: "partner", label: "Cônjuge", className: "top-1/2 -translate-y-1/2 -right-3 translate-x-full" },
  { relation: "sibling", label: "Irmão/ã", className: "top-1/2 -translate-y-1/2 -left-3 -translate-x-full" },
];

export const PersonNode = memo(function PersonNode({ data, selected }: NodeProps<PersonNodeType>) {
  const { canEdit, inlineAdd, rootId, onAdd } = useContext(TreeActionsContext);
  const p = data.person;
  const g = genderStyle[p.gender];

  return (
    <div className="relative" style={{ width: PERSON_W, height: PERSON_H }}>
      <Handle type="target" id="t" position={Position.Top} isConnectable={canEdit} />
      <div
        className={cx(
          "h-full rounded-2xl bg-white border flex items-center gap-3 pl-3 pr-3 overflow-hidden relative cursor-pointer transition-shadow",
          selected ? "border-brand shadow-[0_0_0_3px_rgba(47,107,79,0.18)] shadow-md" : "border-line shadow-sm hover:shadow-md",
          data.isolated && !selected && "border-dashed border-muted/60",
        )}
      >
        <div className={cx("absolute left-0 top-0 bottom-0 w-1", g.bar)} />
        <Avatar person={p} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-[15px] leading-tight truncate" title={fullName(p)}>
            {p.firstName}
          </div>
          {p.lastName && <div className="text-sm leading-tight truncate text-ink/80">{p.lastName}</div>}
          <div className="text-xs text-muted mt-0.5 truncate">
            {p.deathDate && "† "}
            {lifeSpan(p)}
          </div>
        </div>
        {rootId === p.id && <Star size={14} className="absolute top-2 right-2 text-amber-500 fill-amber-400" aria-label="Pessoa principal" />}
      </div>
      <Handle type="source" id="b" position={Position.Bottom} isConnectable={canEdit} />
      {data.isolated && (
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
    <div className="rounded-full bg-[#b9b2a4] border-2 border-paper" style={{ width: UNION_SIZE, height: UNION_SIZE }}>
      <Handle type="target" id="t" position={Position.Top} isConnectable={false} className="!opacity-0 !w-1 !h-1 !min-w-0 !min-h-0" />
      <Handle type="source" id="b" position={Position.Bottom} isConnectable={false} className="!opacity-0 !w-1 !h-1 !min-w-0 !min-h-0" />
    </div>
  );
});

/** Moldura de um casal desenhado na vertical (ensaio de formatos). */
export const FrameNode = memo(function FrameNode({ data }: NodeProps<Node<{ w: number; h: number }, "frame">>) {
  return <div className="rounded-[22px] border-2 border-brand/25 bg-brand-soft/40" style={{ width: data.w, height: data.h }} />;
});

export const nodeTypes = { person: PersonNode, union: UnionNode, frame: FrameNode };

import { FACT_KINDS, FACT_LABELS, type FactKind, type PersonFact } from "@familia/shared";
import { BookOpen, Briefcase, GraduationCap, Home, Smile, X } from "lucide-react";
import type { ReactNode } from "react";

export const factIcon: Record<FactKind, ReactNode> = {
  occupation: <Briefcase size={16} />,
  residence: <Home size={16} />,
  education: <GraduationCap size={16} />,
  religion: <BookOpen size={16} />,
  story: <Smile size={16} />,
};

/** Factos de uma pessoa agrupados por tipo (profissão, onde viveu, …). */
export function FactList({ facts, onDelete }: { facts: PersonFact[]; onDelete?: (f: PersonFact) => void }) {
  return (
    <div className="space-y-3">
      {FACT_KINDS.map((kind) => {
        const list = facts.filter((f) => f.kind === kind);
        if (!list.length) return null;
        return (
          <div key={kind}>
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted mb-1">
              {factIcon[kind]} {FACT_LABELS[kind]}
            </p>
            <ul className="space-y-1">
              {list.map((f) => (
                <li key={f.id} className="group flex items-start gap-2 rounded-xl bg-paper px-3 py-2 text-sm">
                  <span className="flex-1">
                    {f.text}
                    {(f.period || f.place) && <span className="text-muted"> · {[f.period, f.place].filter(Boolean).join(", ")}</span>}
                  </span>
                  {onDelete && (
                    <button
                      onClick={() => onDelete(f)}
                      className="p-1 -m-1 rounded-lg text-muted/70 hover:text-danger hover:bg-danger-soft cursor-pointer"
                      aria-label="Apagar"
                      title="Apagar"
                    >
                      <X size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

import type { AuditEntry } from "@familia/shared";
import { describe, formatWhen } from "../lib/history";

export function HistoryList({ entries, empty = "Sem registos" }: { entries: AuditEntry[]; empty?: string }) {
  if (!entries.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ol className="space-y-3">
      {entries.map((e) => {
        const { text, details } = describe(e);
        return (
          <li key={e.id} className="flex gap-3">
            <span className="mt-0.5 w-7 h-7 shrink-0 rounded-full bg-brand-soft text-brand grid place-items-center text-xs font-semibold">
              {e.userName.trim().slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 text-sm">
              <p>
                <span className="font-medium">{e.userName.replace(/\s+/g, " ")}</span> {text}
              </p>
              {details.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs text-muted">
                  {details.map((d) => (
                    <li key={d} className="break-words">
                      {d}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted mt-0.5">
                {formatWhen(e.createdAt)}
                {e.meta.note === "Pela descrição" && <span className="ml-2 text-brand">✨ pela descrição</span>}
                {e.meta.backfilled && (
                  <span className="ml-2 px-1.5 rounded border border-dashed border-muted/50" title={e.meta.note}>
                    reconstruído
                  </span>
                )}
              </p>
              {e.meta.note && e.meta.note !== "Pela descrição" && e.action !== "describe.apply" && (
                <p className="text-xs text-muted/80 italic">{e.meta.note}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

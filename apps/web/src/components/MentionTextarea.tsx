import { fullName, lifeSpan, nameWithNickname, type Person } from "@familia/shared";
import { UserPlus } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { searchPersons } from "../tree/dialogs";
import { Avatar } from "../tree/nodes";
import { cx } from "./ui";

/** Pessoa mencionada com @: com id quando já existe na árvore, sem id quando é nova. */
export interface Mention {
  name: string;
  id: string | null;
}

/** Texto a enviar: menções de pessoas existentes passam a @[Nome](id). */
export function serializeMentions(text: string, mentions: Mention[]) {
  let out = text;
  // nomes mais compridos primeiro, para "Ana Maria" não ser apanhado por "Ana"
  for (const m of [...mentions].sort((a, b) => b.name.length - a.name.length)) {
    if (m.id) out = out.split(`@${m.name}`).join(`@[${m.name}](${m.id})`);
  }
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** O texto com as menções coloridas: verde = já existe na árvore, vermelho = pessoa nova. */
function highlight(text: string, mentions: Mention[]): ReactNode[] {
  const names = [...new Set(mentions.map((m) => m.name))].sort((a, b) => b.length - a.length);
  if (!names.length) return [text];
  const re = new RegExp(`@(${names.map(escapeRe).join("|")})`, "g");
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const known = mentions.some((x) => x.name === m[1] && x.id);
    out.push(text.slice(last, m.index));
    out.push(
      <mark key={m.index} className={cx("rounded-sm", known ? "bg-brand-soft text-brand" : "bg-danger-soft text-danger")}>
        {m[0]}
      </mark>,
    );
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

/** Texto antes do cursor que está a ser escrito como menção ("@Ab" → "Ab"). */
function activeQuery(text: string, caret: number) {
  const m = text.slice(0, caret).match(/(?:^|\s)@([^@\n]{0,40})$/);
  if (!m) return null;
  const q = m[1];
  // até três palavras: depois disso já é texto normal
  if (q.split(/\s+/).length > 3 || /[.,;:!?]/.test(q)) return null;
  return q;
}

/**
 * Caixa de texto com menções ao estilo WhatsApp: ao escrever "@" aparecem as pessoas da árvore;
 * um nome que ainda não existe pode ser marcado como pessoa nova.
 */
export function MentionTextarea({
  value,
  onChange,
  mentions,
  onMentionsChange,
  persons,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  mentions: Mention[];
  onMentionsChange: (m: Mention[]) => void;
  persons: Person[];
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  // posição do cursor a repor logo após o React atualizar o texto (antes da próxima tecla)
  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingCaret.current === null || !ref.current) return;
    ref.current.focus();
    ref.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [value]);
  const [caret, setCaret] = useState(0);
  const query = activeQuery(value, caret);
  const results = useMemo(() => (query === null ? [] : searchPersons(persons, query).slice(0, 6)), [persons, query]);

  function insert(name: string, id: string | null) {
    const before = value.slice(0, caret).replace(/@([^@\n]{0,40})$/, `@${name} `);
    const next = before + value.slice(caret);
    onChange(next);
    if (!mentions.some((m) => m.name === name && m.id === id)) onMentionsChange([...mentions, { name, id }]);
    pendingCaret.current = before.length;
    setCaret(before.length);
  }

  // só mostra as menções que ainda estão no texto
  const visible = mentions.filter((m) => value.includes(`@${m.name}`));

  return (
    <div className="space-y-2">
      <div className="relative">
        {/* camada por trás com as cores; a caixa de texto por cima fica transparente (só se vê o cursor) */}
        <div
          ref={backdrop}
          aria-hidden
          className="absolute inset-0 overflow-hidden rounded-2xl border border-transparent bg-card px-4 py-3 text-base leading-relaxed whitespace-pre-wrap break-words text-ink pointer-events-none"
        >
          {highlight(value, mentions)}
          {"\n"}
        </div>
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setCaret(e.target.selectionStart);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onScroll={(e) => {
            if (backdrop.current) backdrop.current.scrollTop = e.currentTarget.scrollTop;
          }}
          spellCheck={false}
          onKeyDown={(e) => {
            if (query !== null && e.key === "Enter" && results[0]) {
              e.preventDefault();
              insert(fullName(results[0]), results[0].id);
            }
          }}
          rows={6}
          placeholder={placeholder}
          className="relative block w-full rounded-2xl border border-line bg-transparent px-4 py-3 text-base leading-relaxed text-transparent caret-ink whitespace-pre-wrap break-words outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 resize-none placeholder:text-muted/70"
        />
        {query !== null && (
          <div className="absolute left-2 right-2 top-full mt-1 z-10 bg-card border border-line rounded-2xl shadow-lg p-1 max-h-64 overflow-y-auto">
            {results.map((p) => (
              <button
                key={p.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(fullName(p), p.id)}
                className="w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-paper text-left cursor-pointer"
              >
                <Avatar person={p} size={32} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium truncate">{nameWithNickname(p)}</span>
                  <span className="block text-xs text-muted">{lifeSpan(p)}</span>
                </span>
              </button>
            ))}
            {query.trim().length >= 2 && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(query.trim(), null)}
                className="w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-paper text-left text-brand cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-brand-soft grid place-items-center">
                  <UserPlus size={16} />
                </span>
                <span className="text-sm">
                  Pessoa nova: <strong>{query.trim()}</strong>
                </span>
              </button>
            )}
            {!results.length && query.trim().length < 2 && <p className="text-xs text-muted px-3 py-2">Escreva o nome…</p>}
          </div>
        )}
      </div>
      {visible.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {visible.map((m) => (
            <span
              key={`${m.id}-${m.name}`}
              className={cx(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs",
                m.id ? "bg-brand-soft text-brand" : "bg-danger-soft text-danger border border-dashed border-danger/30",
              )}
            >
              {!m.id && <UserPlus size={12} />}@{m.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

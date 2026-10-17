import { X } from "lucide-react";
import { useEffect, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-brand text-white hover:bg-brand/90 shadow-sm",
  secondary: "bg-card text-ink border border-line hover:bg-paper",
  ghost: "text-ink hover:bg-ink/5",
  danger: "text-danger hover:bg-danger-soft",
};

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 h-11 sm:h-10 text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer",
        variants[variant],
        className,
      )}
    />
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx(
        "w-full h-11 sm:h-10 rounded-xl border border-line bg-card px-3 text-base sm:text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 placeholder:text-muted/70",
        className,
      )}
    />
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted/80">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
}) {
  return (
    <div className="flex rounded-xl border border-line bg-paper p-1 gap-1">
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "flex-1 h-9 sm:h-8 rounded-lg text-sm transition-colors cursor-pointer",
            value === o.value ? "bg-card shadow-sm font-medium" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Janela no ecrã todo: título e fechar numa barra em cima; o conteúdo numa coluna centrada que faz scroll.
 * Desenhada no body: dentro do cabeçalho (com desfoque) um elemento fixo ficaria preso a ele.
 */
export function Modal({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex flex-col bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="h-14 shrink-0 border-b border-line">
        <div className="h-full mx-auto w-full max-w-2xl flex items-center gap-2 pl-5 pr-3">
          <h2 id={titleId} className="flex-1 min-w-0 truncate text-base font-semibold">
            {title}
          </h2>
          <button onClick={onClose} className="shrink-0 p-2 rounded-xl hover:bg-ink/5 cursor-pointer" aria-label="Fechar">
            <X size={20} />
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-5 py-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Ícone da app (o F de Família). `?v=`: mudar quando o ícone mudar, o Cloudflare guarda-o 4 horas. */
export function Logo({ className }: { className?: string }) {
  return <img src="/favicon.svg?v=2" alt="" className={className} />;
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="text-sm text-danger">{error instanceof Error ? error.message : String(error)}</p>;
}

export { cx };

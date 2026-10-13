import { CalendarDays } from "lucide-react";
import { formatDate, parseDate, toPickerValue } from "../lib/dates";
import { Input } from "./ui";

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Data escrita à mão (aceita só o ano, mês/ano ou data completa) ou escolhida no calendário do sistema.
 * O <input type="date"> fica invisível por cima do ícone, para abrir o seletor nativo também no iPhone.
 */
export function DateInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative">
      <Input
        value={value}
        onChange={(e) => {
          // no Android fechar o teclado não tira o foco, por isso formata logo ao 8.º dígito
          const v = e.target.value;
          const d = /^\d{8}$/.test(v.replace(/\s/g, "")) ? parseDate(v) : null;
          onChange(d ? formatDate(d) : v);
        }}
        onBlur={() => {
          const d = parseDate(value);
          if (d) onChange(formatDate(d));
        }}
        placeholder={placeholder}
        inputMode="numeric"
        className="pr-11"
      />
      <div className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg grid place-items-center text-muted hover:text-brand hover:bg-brand-soft">
        <CalendarDays size={18} />
        <input
          type="date"
          aria-label="Escolher no calendário"
          title="Escolher no calendário"
          tabIndex={-1}
          max={today()}
          value={toPickerValue(value)}
          onChange={(e) => e.target.value && onChange(formatDate(e.target.value))}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker();
            } catch {
              // browsers sem showPicker abrem o seletor com o próprio toque
            }
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>
    </div>
  );
}

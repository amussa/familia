import { nameUnknown, UNKNOWN_NAME, type Gender, type PersonInput } from "@familia/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { DateInput } from "../components/DateInput";
import { Button, cx, ErrorText, Field, Input, Segmented } from "../components/ui";
import { formatDate, parseDate } from "../lib/dates";

export interface PersonFormValues {
  firstName: string;
  lastName: string;
  nickname: string;
  gender: Gender;
  birthDate: string;
  deathDate: string;
  birthPlace: string;
  deathPlace: string;
  notes: string;
}

export function toFormValues(p?: Partial<PersonInput> | null): PersonFormValues {
  return {
    firstName: p?.firstName ?? "",
    lastName: p?.lastName ?? "",
    nickname: p?.nickname ?? "",
    gender: p?.gender ?? "unknown",
    birthDate: formatDate(p?.birthDate),
    deathDate: formatDate(p?.deathDate),
    birthPlace: p?.birthPlace ?? "",
    deathPlace: p?.deathPlace ?? "",
    notes: p?.notes ?? "",
  };
}

export const genderOptions = [
  { value: "female" as const, label: "Mulher" },
  { value: "male" as const, label: "Homem" },
  { value: "unknown" as const, label: "—" },
];

/** Valida e converte para o formato da API; lança erro com mensagem amigável. */
export function toInput(v: PersonFormValues): PersonInput {
  const birthDate = parseDate(v.birthDate);
  const deathDate = parseDate(v.deathDate);
  if (!v.firstName.trim()) throw new Error("Escreva pelo menos o nome próprio");
  if (birthDate === undefined) throw new Error("Data de nascimento inválida (ex.: 21/03/1950, 03/1950 ou 1950)");
  if (deathDate === undefined) throw new Error("Data de falecimento inválida (ex.: 2010)");
  return {
    firstName: v.firstName.trim(),
    lastName: v.lastName.trim() || null,
    nickname: v.nickname.trim().replace(/^["“«']+|["”»']+$/g, "") || null,
    gender: v.gender,
    birthDate,
    deathDate,
    birthPlace: v.birthPlace.trim() || null,
    deathPlace: v.deathPlace.trim() || null,
    notes: v.notes.trim() || null,
  };
}

export function PersonForm({
  initial,
  onSubmit,
  submitLabel,
  compact,
  pending,
  footer,
  autoFocus = true,
}: {
  initial: PersonFormValues;
  onSubmit: (input: PersonInput) => Promise<unknown> | void;
  submitLabel: string;
  compact?: boolean;
  pending?: boolean;
  footer?: ReactNode;
  autoFocus?: boolean;
}) {
  const [v, setV] = useState(initial);
  const [error, setError] = useState<unknown>(null);
  const set = <K extends keyof PersonFormValues>(k: K) => (val: PersonFormValues[K]) => setV((s) => ({ ...s, [k]: val }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await onSubmit(toInput(v));
    } catch (err) {
      setError(err);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nome">
          <Input
            value={v.firstName}
            onChange={(e) => set("firstName")(e.target.value)}
            autoFocus={autoFocus && !nameUnknown(v)}
            disabled={nameUnknown(v)}
            className={cx(nameUnknown(v) && "opacity-60 text-center font-semibold")}
            placeholder="ex.: Sara"
          />
        </Field>
        <Field label="Apelido">
          <Input value={v.lastName} onChange={(e) => set("lastName")(e.target.value)} placeholder="ex.: Adam" />
        </Field>
      </div>
      {/* quem sabemos que existe mas de quem não se lembra o nome: aparece com "?" */}
      <label className="flex items-center gap-2 text-sm text-muted cursor-pointer select-none">
        <input
          type="checkbox"
          className="size-4 accent-brand cursor-pointer"
          checked={nameUnknown(v)}
          onChange={(e) => set("firstName")(e.target.checked ? UNKNOWN_NAME : "")}
        />
        Não sabemos o nome
      </label>
      {!compact && (
        <Field label="Alcunha" hint="Como é conhecido/a na família. Aparece no cartão.">
          <Input value={v.nickname} onChange={(e) => set("nickname")(e.target.value)} placeholder="opcional, ex.: Dani" />
        </Field>
      )}
      <Segmented value={v.gender} onChange={set("gender")} options={genderOptions} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nascimento">
          <DateInput value={v.birthDate} onChange={set("birthDate")} placeholder="ex.: 1985" />
        </Field>
        <Field label="Falecimento">
          <DateInput value={v.deathDate} onChange={set("deathDate")} placeholder="opcional" />
        </Field>
      </div>
      {!compact && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Onde nasceu">
              <Input value={v.birthPlace} onChange={(e) => set("birthPlace")(e.target.value)} placeholder="ex.: Inhambane" />
            </Field>
            <Field label="Onde faleceu">
              <Input value={v.deathPlace} onChange={(e) => set("deathPlace")(e.target.value)} placeholder="opcional" />
            </Field>
          </div>
          <Field label="Outras informações">
            <textarea
              value={v.notes}
              onChange={(e) => set("notes")(e.target.value)}
              rows={4}
              className="w-full rounded-xl border border-line bg-card px-3 py-2 text-base sm:text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 resize-y"
              placeholder="Tudo o resto: línguas que falava, curiosidades…"
            />
          </Field>
        </>
      )}
      <ErrorText error={error} />
      <div className="flex items-center gap-2 pt-1">
        <Button type="submit" disabled={pending} className="flex-1">
          {pending ? "A guardar…" : submitLabel}
        </Button>
        {footer}
      </div>
    </form>
  );
}

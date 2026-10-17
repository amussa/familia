import { activityText, FACT_LABELS, RELATION_LABEL, type AuditEntry } from "@familia/shared";
import { formatDate } from "./dates";

const fieldLabel: Record<string, string> = {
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

const genderLabel: Record<string, string> = { male: "homem", female: "mulher", unknown: "—" };

function value(field: string, v: unknown) {
  if (v === null || v === undefined || v === "") return "—";
  if (field === "gender") return genderLabel[String(v)] ?? String(v);
  if (field === "birthDate" || field === "deathDate") return formatDate(String(v));
  const s = String(v);
  return s.length > 60 ? `${s.slice(0, 60)}…` : s;
}

/** Frase do histórico (sem o autor) e linhas de detalhe com os valores antes → depois. */
export function describe(e: AuditEntry): { text: string; details: string[] } {
  return { text: activityText(e), details: details(e) };
}

function details(e: AuditEntry): string[] {
  const m = e.meta;
  switch (e.action) {
    case "person.update":
      return Object.entries(m.changes ?? {}).map(([f, [a, b]]) => `${fieldLabel[f] ?? f}: ${value(f, a)} → ${value(f, b)}`);
    case "relation.change":
      return [`${m.relation ? RELATION_LABEL[m.relation] : ""} → ${m.newRelation ? RELATION_LABEL[m.newRelation] : "?"}`];
    case "describe.apply":
      return m.note ? [`«${m.note.replace(/@\[([^\]]+)\]\([^)]+\)/g, "@$1")}»`] : [];
    case "fact.add":
    case "fact.delete": {
      const f = m.fact;
      return f ? [`${FACT_LABELS[f.kind]}: ${f.text}${f.period || f.place ? ` (${[f.period, f.place].filter(Boolean).join(", ")})` : ""}`] : [];
    }
    default:
      return [];
  }
}

const fmt = new Intl.DateTimeFormat("pt-PT", { dateStyle: "short", timeStyle: "short" });
export const formatWhen = (iso: string) => fmt.format(new Date(iso));

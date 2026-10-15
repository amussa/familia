import { FACT_LABELS, type AuditEntry, type Relation } from "@familia/shared";
import { formatDate } from "./dates";

const relationLabel: Record<Relation, string> = {
  parent: "pai/mãe",
  child: "filho/a",
  partner: "cônjuge",
  sibling: "irmão/irmã",
};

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

const roleLabel: Record<string, string> = { owner: "dono", editor: "pode editar", viewer: "só ver" };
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
  const m = e.meta;
  const who = m.personName ?? "uma pessoa";
  const other = m.relatedName ?? "outra pessoa";
  const rel = m.relation ? relationLabel[m.relation] : "";
  const changes = Object.entries(m.changes ?? {});

  switch (e.action) {
    case "tree.create":
      return { text: `criou a árvore «${m.name}»`, details: [] };
    case "tree.rename":
      return { text: `mudou o nome da árvore de «${m.from}» para «${m.to}»`, details: [] };
    case "person.create":
      return { text: m.relation ? `adicionou ${who} como ${rel} de ${other}` : `adicionou ${who}`, details: [] };
    case "relation.add":
      return { text: `ligou ${who} como ${rel} de ${other}`, details: [] };
    case "person.update":
      return {
        text: `editou ${who}`,
        details: changes.map(([f, [a, b]]) => `${fieldLabel[f] ?? f}: ${value(f, a)} → ${value(f, b)}`),
      };
    case "person.delete":
      return { text: `apagou ${who}`, details: [] };
    case "person.photo":
      return { text: `mudou a foto de ${who}`, details: [] };
    case "person.photo.delete":
      return { text: `removeu a foto de ${who}`, details: [] };
    case "person.root.remove":
      return { text: `tirou ${who} de pessoa principal`, details: [] };
    case "person.root":
      return { text: `definiu ${who} como pessoa principal`, details: [] };
    case "relation.remove.parents":
      return { text: `desligou ${who} dos pais${m.parents?.length ? ` (${m.parents.join(" e ")})` : ""}`, details: [] };
    case "relation.remove.partner":
      return { text: `removeu a ligação de cônjuges entre ${who} e ${other}`, details: [] };
    case "relation.remove":
      return { text: `removeu a relação: ${who} como ${rel} de ${other}`, details: [] };
    case "relation.change":
      return {
        text: `corrigiu a relação de ${who} com ${other}`,
        details: [`${rel} → ${m.newRelation ? relationLabel[m.newRelation] : "?"}`],
      };
    case "describe.apply":
      return { text: `descreveu a família de ${who}`, details: m.note ? [`«${m.note.replace(/@\[([^\]]+)\]\([^)]+\)/g, "@$1")}»`] : [] };
    case "fact.add":
    case "fact.delete": {
      const f = m.fact;
      const what = f ? `${FACT_LABELS[f.kind]}: ${f.text}${f.period || f.place ? ` (${[f.period, f.place].filter(Boolean).join(", ")})` : ""}` : "";
      return { text: `${e.action === "fact.add" ? "acrescentou" : "apagou"} um facto sobre ${who}`, details: what ? [what] : [] };
    }
    case "member.join":
      return { text: `juntou-se à árvore (${roleLabel[m.role ?? ""] ?? m.role})`, details: [] };
    case "member.password_link":
      return { text: `criou um link de senha nova para ${m.memberName}`, details: [] };
    case "member.remove":
      return { text: `removeu ${m.memberName} da árvore`, details: [] };
    case "invite.create":
      return { text: `criou um convite (${roleLabel[m.role ?? ""] ?? m.role})`, details: [] };
    default:
      return { text: e.action, details: [] };
  }
}

const fmt = new Intl.DateTimeFormat("pt-PT", { dateStyle: "short", timeStyle: "short" });
export const formatWhen = (iso: string) => fmt.format(new Date(iso));

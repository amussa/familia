import { z } from "zod";

export { impossibleChildLinks } from "./generations";

export const GENDERS = ["male", "female", "unknown"] as const;
export const ROLES = ["owner", "editor", "viewer"] as const;
export const RELATIONS = ["parent", "partner", "child", "sibling"] as const;

export type Gender = (typeof GENDERS)[number];
export type Role = (typeof ROLES)[number];
export type Relation = (typeof RELATIONS)[number];

// Datas parciais: "1950", "1950-03" ou "1950-03-21"
const partialDate = z
  .string()
  .regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "Use AAAA, AAAA-MM ou AAAA-MM-DD")
  .nullable()
  .optional();

export const personInput = z.object({
  firstName: z.string().trim().min(1, "Nome obrigatório").max(100),
  lastName: z.string().trim().max(100).nullable().optional(),
  nickname: z.string().trim().max(60).nullable().optional(),
  gender: z.enum(GENDERS).default("unknown"),
  birthDate: partialDate,
  deathDate: partialDate,
  birthPlace: z.string().trim().max(200).nullable().optional(),
  deathPlace: z.string().trim().max(200).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
});
export type PersonInput = z.input<typeof personInput>;

// sem o valor por omissão do género: uma edição parcial não pode repor "unknown"
export const personPatch = personInput.extend({ gender: z.enum(GENDERS) }).partial();
export type PersonPatch = z.input<typeof personPatch>;

/**
 * Liga `personId` a outra pessoa (nova ou existente).
 * "parent": a outra pessoa é pai/mãe de personId, "child": é filho/a, etc.
 */
export const relationInput = z
  .object({
    relation: z.enum(RELATIONS),
    personId: z.string(),
    existingId: z.string().optional(),
    newPerson: personInput.optional(),
    // Para "child": a que união (casal) pertence o filho, quando há várias
    unionId: z.string().optional(),
    // Para "parent": outros filhos que ficam com o mesmo pai/mãe (o "?" de vários filhos sem o outro
    // progenitor); fica no lugar vago do casal de cada um
    alsoFor: z.array(z.string()).max(200).optional(),
  })
  .refine((v) => !!v.existingId !== !!v.newPerson, {
    message: "Indique uma pessoa existente ou nova, não ambas",
  });
export type RelationInput = z.input<typeof relationInput>;

export const relationChangeInput = z.object({ from: z.enum(RELATIONS), to: z.enum(RELATIONS) });

export const treeInput = z.object({ name: z.string().trim().min(1).max(120) });

export const inviteInput = z.object({ role: z.enum(["editor", "viewer"]).default("editor") });
export const joinLinkInput = z.object({ role: z.enum(["editor", "viewer"]).optional(), regenerate: z.boolean().optional() });

/** Preferências de cada utilizador, guardadas na conta (iguais em todos os dispositivos). */
export const preferencesInput = z
  .object({
    /** formato da árvore */
    format: z.enum(["horizontal", "vertical"]),
    /** null: segue o tema do telemóvel/computador */
    theme: z.enum(["light", "dark"]).nullable(),
    /** painel da pessoa fixado aberto (desktop) */
    panelPinned: z.boolean(),
    /** última família aberta */
    lastTreeId: z.string().max(64).nullable(),
    /**
     * quando a app instalada foi aberta pela última vez, por tipo de aparelho: no browser desse
     * aparelho já não se sugere instalar (no iPhone a app e o Safari não partilham dados)
     */
    installedOn: z
      .object({ ios: z.string().max(40), android: z.string().max(40), desktop: z.string().max(40) })
      .partial(),
  })
  .partial();
export type Preferences = z.output<typeof preferencesInput>;

export interface Person {
  id: string;
  treeId: string;
  firstName: string;
  lastName: string | null;
  /** alcunha: como é conhecido(a) na família */
  nickname: string | null;
  gender: Gender;
  birthDate: string | null;
  deathDate: string | null;
  birthPlace: string | null;
  deathPlace: string | null;
  notes: string | null;
  hasPhoto: boolean;
  updatedAt: string;
}

/** Um casal (ou pai/mãe solteiro/a, ou pais desconhecidos) de onde descem filhos. */
export interface Union {
  id: string;
  partnerA: string | null;
  partnerB: string | null;
  children: string[];
}

export interface TreeSummary {
  id: string;
  name: string;
  role: Role;
  rootPersonId: string | null;
  /** só para o dono: pedidos de senha nova por tratar */
  pendingResets?: number;
}

// tudo o que não cabe nestes tipos vai para o campo genérico da pessoa ("Outras informações" = notes)
export const FACT_KINDS = ["occupation", "residence", "education", "religion", "story"] as const;
export type FactKind = (typeof FACT_KINDS)[number];
export const FACT_LABELS: Record<FactKind, string> = {
  occupation: "Profissão",
  residence: "Onde viveu",
  education: "Estudos",
  religion: "Religião",
  story: "Histórias e factos",
};

export interface PersonFact {
  id: string;
  personId: string;
  kind: FactKind;
  text: string;
  period: string | null;
  place: string | null;
  createdAt: string;
}

export interface TreeGraph {
  tree: TreeSummary;
  facts: PersonFact[];
  /** o servidor tem a descrição por IA configurada */
  aiEnabled: boolean;
  persons: Person[];
  unions: Union[];
}

export interface Member {
  userId: string;
  name: string;
  /** telefone (+258 …) ou email */
  identifier: string;
  role: Role;
  /** pediu uma senha nova e ainda não foi tratado */
  resetRequested: boolean;
}

export function fullName(p: { firstName: string; lastName?: string | null }) {
  return [p.firstName, p.lastName].filter(Boolean).join(" ");
}

/** Nome de quem sabemos que existe mas de quem não se lembra o nome: aparece com "?". */
export const UNKNOWN_NAME = "?";
export const nameUnknown = (p: { firstName: string }) => p.firstName.trim() === UNKNOWN_NAME;

/** Nome com a alcunha entre aspas: Hassamo “Zinho” Jussab. */
export function nameWithNickname(p: { firstName: string; lastName?: string | null; nickname?: string | null }) {
  return [p.firstName, p.nickname && `“${p.nickname}”`, p.lastName].filter(Boolean).join(" ");
}

export function lifeSpan(p: Pick<Person, "birthDate" | "deathDate">) {
  const b = p.birthDate?.slice(0, 4);
  const d = p.deathDate?.slice(0, 4);
  if (!b && !d) return "";
  return d ? `${b ?? "?"} – ${d}` : `n. ${b}`;
}

// ---------- Histórico ----------

export type AuditAction =
  | "tree.create"
  | "tree.rename"
  | "person.create"
  | "person.update"
  | "person.delete"
  | "person.photo"
  | "person.photo.delete"
  | "person.root"
  | "person.root.remove"
  | "describe.apply"
  | "fact.add"
  | "fact.delete"
  | "relation.add"
  | "relation.remove.parents"
  | "relation.remove.partner"
  | "relation.remove"
  | "relation.change"
  | "member.join"
  | "member.remove"
  | "invite.create"
  | "member.password_link";

export interface AuditEntry {
  id: string;
  userId: string | null;
  userName: string;
  action: AuditAction;
  personId: string | null;
  relatedPersonId: string | null;
  meta: {
    personName?: string;
    relatedName?: string;
    relation?: Relation;
    /** em "relation.change": o tipo correto que substituiu `relation` */
    newRelation?: Relation;
    changes?: Record<string, [unknown, unknown]>;
    parents?: string[];
    name?: string;
    from?: string;
    to?: string;
    role?: Role;
    memberName?: string;
    fact?: { kind: FactKind; text: string; period: string | null; place: string | null };
    /** registo reconstruído depois do facto (antes de o histórico existir) */
    backfilled?: boolean;
    /** alteração aplicada pela descrição por IA (não gera notificações) */
    ai?: boolean;
    note?: string;
  };
  createdAt: string;
}

/** Quem contribuiu para a árvore (desde o início). Só vem quem fez alterações (nunca zeros). */
export interface Contributor {
  userId: string | null;
  userName: string;
  /** pessoas que acrescentou e ainda estão na árvore (somadas, dão as pessoas da árvore) */
  added: number;
  /** pessoas diferentes, ainda na árvore, em que corrigiu dados */
  corrected: number;
  photos: number;
  relations: number;
  facts: number;
  lastAt: string;
}

export const RELATION_LABEL: Record<Relation, string> = {
  parent: "pai/mãe",
  child: "filho/a",
  partner: "cônjuge",
  sibling: "irmão/irmã",
};
export const ROLE_LABEL: Record<Role, string> = { owner: "dono", editor: "pode editar", viewer: "só ver" };

/** Frase da atividade, sem o autor: "adicionou Maria Momade". No histórico e nas notificações. */
export function activityText(e: Pick<AuditEntry, "action" | "meta">): string {
  const m = e.meta;
  const who = m.personName ?? "uma pessoa";
  const other = m.relatedName ?? "outra pessoa";
  const rel = m.relation ? RELATION_LABEL[m.relation] : "";
  const role = m.role ? ROLE_LABEL[m.role] : "";
  switch (e.action) {
    case "tree.create":
      return `criou a árvore «${m.name}»`;
    case "tree.rename":
      return `mudou o nome da árvore de «${m.from}» para «${m.to}»`;
    case "person.create":
      return m.relation ? `adicionou ${who} como ${rel} de ${other}` : `adicionou ${who}`;
    case "relation.add":
      return `ligou ${who} como ${rel} de ${other}`;
    case "person.update":
      return `editou ${who}`;
    case "person.delete":
      return `apagou ${who}`;
    case "person.photo":
      return `mudou a foto de ${who}`;
    case "person.photo.delete":
      return `removeu a foto de ${who}`;
    case "person.root.remove":
      return `tirou ${who} de pessoa principal`;
    case "person.root":
      return `definiu ${who} como pessoa principal`;
    case "relation.remove.parents":
      return `desligou ${who} dos pais${m.parents?.length ? ` (${m.parents.join(" e ")})` : ""}`;
    case "relation.remove.partner":
      return `removeu a ligação de cônjuges entre ${who} e ${other}`;
    case "relation.remove":
      return `removeu a relação: ${who} como ${rel} de ${other}`;
    case "relation.change":
      return `corrigiu a relação de ${who} com ${other}`;
    case "describe.apply":
      return `descreveu a família de ${who}`;
    case "fact.add":
      return `acrescentou um facto sobre ${who}`;
    case "fact.delete":
      return `apagou um facto sobre ${who}`;
    case "member.join":
      return role ? `juntou-se à árvore (${role})` : "juntou-se à árvore";
    case "member.password_link":
      return `criou um link de senha nova para ${m.memberName}`;
    case "member.remove":
      return `removeu ${m.memberName} da árvore`;
    case "invite.create":
      return role ? `criou um convite (${role})` : "criou um convite";
    default:
      return e.action;
  }
}

// ---------- Notificações ----------

/** Subscrição de notificações de um browser (PushSubscription.toJSON()). */
export const pushSubscriptionInput = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export type PushSubscriptionInput = z.input<typeof pushSubscriptionInput>;

// ---------- Descrição por IA ----------

/** Referência a uma pessoa num plano: id de alguém que já existe, ou "new:N1" para uma pessoa nova. */
export type PlanRef = string;
export const isNewRef = (ref: PlanRef) => ref.startsWith("new:");

export const DESCRIBE_MAX = 3000;

export const describeInput = z.object({
  personId: z.string(),
  text: z.string().trim().min(3, "Escreva um pouco mais").max(DESCRIBE_MAX, "Texto demasiado longo"),
});

export const UPDATE_FIELDS = ["firstName", "lastName", "nickname", "gender", "birthDate", "deathDate", "birthPlace", "deathPlace", "notes"] as const;
export type UpdateField = (typeof UPDATE_FIELDS)[number];

export interface PlanNewPerson {
  ref: PlanRef; // "new:N1"
  firstName: string;
  lastName: string | null;
  nickname: string | null;
  gender: Gender;
  birthDate: string | null;
  deathDate: string | null;
  birthPlace: string | null;
  deathPlace: string | null;
  /** campo genérico: tudo o que não cabe nos outros campos */
  notes: string | null;
  /** id de alguém na árvore que pode ser a mesma pessoa */
  possibleMatch: string | null;
}

/** `who` é `is` de `of` — ex.: { who: "new:N1", is: "child", of: "<id>" } → N1 é filho/a de <id>. */
export interface PlanRelation {
  who: PlanRef;
  is: Relation;
  of: PlanRef;
}

export interface PlanUpdate {
  personId: string;
  field: UpdateField;
  value: string | null;
}

/** Facto sobre uma pessoa (existente ou nova) extraído da descrição. */
export interface PlanFact {
  who: PlanRef;
  kind: FactKind;
  text: string;
  period: string | null;
  place: string | null;
}

export interface DescribePlan {
  /** descrição guardada no servidor (texto original + plano) */
  descriptionId: string;
  summary: string;
  facts: PlanFact[];
  newPeople: PlanNewPerson[];
  relations: PlanRelation[];
  updates: PlanUpdate[];
  doubts: string[];
}

const partialDateOrNull = z
  .string()
  .regex(/^\d{4}(-\d{2}(-\d{2})?)?$/)
  .nullable();

export const applyPlanInput = z.object({
  personId: z.string(),
  descriptionId: z.string(),
  text: z.string().max(DESCRIBE_MAX),
  newPeople: z
    .array(
      z.object({
        ref: z.string().regex(/^new:N\d+$/),
        firstName: z.string().trim().min(1).max(100),
        lastName: z.string().trim().max(100).nullable(),
        nickname: z.string().trim().max(60).nullable().optional(),
        gender: z.enum(GENDERS),
        birthDate: partialDateOrNull,
        deathDate: partialDateOrNull,
        birthPlace: z.string().trim().max(200).nullable(),
        deathPlace: z.string().trim().max(200).nullable(),
        notes: z.string().trim().max(5000).nullable(),
        /** em vez de criar, usar esta pessoa que já existe */
        mergeInto: z.string().nullable(),
      }),
    )
    .max(50),
  relations: z.array(z.object({ who: z.string(), is: z.enum(RELATIONS), of: z.string() })).max(100),
  updates: z
    .array(z.object({ personId: z.string(), field: z.enum(UPDATE_FIELDS), value: z.string().max(5000).nullable() }))
    .max(50),
  facts: z
    .array(
      z.object({
        who: z.string(),
        kind: z.enum(FACT_KINDS),
        text: z.string().trim().min(1).max(2000),
        period: z.string().trim().max(100).nullable(),
        place: z.string().trim().max(200).nullable(),
      }),
    )
    .max(100),
});
export type ApplyPlanInput = z.input<typeof applyPlanInput>;

// ---------- Identificador da conta: email ou telefone ----------

/** Contas por telefone usam um email técnico neste domínio (nunca recebe mensagens). */
export const PHONE_DOMAIN = "telefone.familia.app.co.mz";

/**
 * "84 123 4567", "+258 84 123 4567", "00258841234567" → "258841234567".
 * Números moçambicanos de 9 dígitos (8x…) recebem o indicativo 258.
 */
export function normalizePhone(input: string) {
  let d = input.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 9 && d.startsWith("8")) d = `258${d}`;
  return d.length >= 8 && d.length <= 15 ? d : null;
}

/** Converte o que a pessoa escreveu no email usado para entrar (real ou técnico). */
export function identifierToEmail(input: string): { email: string; kind: "email" | "phone" } | null {
  const v = input.trim().toLowerCase();
  if (v.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? { email: v, kind: "email" } : null;
  const phone = normalizePhone(v);
  return phone ? { email: `${phone}@${PHONE_DOMAIN}`, kind: "phone" } : null;
}

/** Como mostrar o identificador: "+258 84 123 4567" ou o email. */
export function displayIdentifier(email: string) {
  if (!email.endsWith(`@${PHONE_DOMAIN}`)) return email;
  const d = email.split("@")[0];
  if (d.startsWith("258") && d.length === 12) return `+258 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8)}`;
  return `+${d}`;
}

/** Primeiro nome, para botões e títulos curtos ("Aissa Nuro Momade" → "Aissa"). */
export const shortName = (p: { firstName: string }) => p.firstName.trim().split(/\s+/)[0];

// ---------- Livro da família ----------

export interface BookEdition {
  id: string;
  createdAt: string;
  pages: number;
  persons: number;
  bytes: number;
}

export interface BookStatus {
  /** mais recente primeiro */
  editions: BookEdition[];
  /** está a ser gerada uma edição agora */
  building: boolean;
  /** há alterações à árvore depois da última edição (entram na edição do fim do dia) */
  pendingChanges: boolean;
  /** a última tentativa de gerar falhou */
  error: string | null;
}

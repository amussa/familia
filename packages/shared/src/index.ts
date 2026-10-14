import { z } from "zod";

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
  })
  .refine((v) => !!v.existingId !== !!v.newPerson, {
    message: "Indique uma pessoa existente ou nova, não ambas",
  });
export type RelationInput = z.input<typeof relationInput>;

export const relationChangeInput = z.object({ from: z.enum(RELATIONS), to: z.enum(RELATIONS) });

export const treeInput = z.object({ name: z.string().trim().min(1).max(120) });

export const inviteInput = z.object({ role: z.enum(["editor", "viewer"]).default("editor") });

export interface Person {
  id: string;
  treeId: string;
  firstName: string;
  lastName: string | null;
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
  email: string;
  role: Role;
}

export function fullName(p: { firstName: string; lastName?: string | null }) {
  return [p.firstName, p.lastName].filter(Boolean).join(" ");
}

export function lifeSpan(p: Pick<Person, "birthDate" | "deathDate">) {
  const b = p.birthDate?.slice(0, 4);
  const d = p.deathDate?.slice(0, 4);
  if (!b && !d) return "";
  return d ? `${b ?? "?"} – ${d}` : `n. ${b}`;
}

// ---------- Palavras-passe ----------

const COMMON_PASSWORDS = new Set([
  "12345678", "123456789", "1234567890", "87654321", "11111111", "00000000", "12341234", "11223344",
  "password", "password1", "password123", "passw0rd", "qwerty123", "qwertyuiop", "abc12345", "abcd1234",
  "iloveyou", "welcome1", "admin123", "letmein1", "senha123", "senha1234", "palavrapasse", "mocambique",
  "mozambique", "maputo123", "familia123", "familia1", "benfica1", "sporting1", "football1", "123qweasd",
]);

export const PASSWORD_MIN = 10;

/** Regras ainda por cumprir (lista vazia = palavra-passe aceite). Usada no servidor e no formulário. */
export function passwordProblems(pw: string, email?: string) {
  const problems: string[] = [];
  if (pw.length < PASSWORD_MIN) problems.push(`Pelo menos ${PASSWORD_MIN} caracteres`);
  if (!/[a-zà-ÿ]/i.test(pw) || !/\d/.test(pw)) problems.push("Letras e números");
  if (/^(.)\1+$/.test(pw) || COMMON_PASSWORDS.has(pw.toLowerCase())) problems.push("Não pode ser uma palavra-passe comum");
  const user = email?.split("@")[0]?.toLowerCase();
  if (user && user.length >= 4 && pw.toLowerCase().includes(user)) problems.push("Não pode conter o seu email");
  return problems;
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
  | "invite.create";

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
    note?: string;
  };
  createdAt: string;
}

// ---------- Descrição por IA ----------

/** Referência a uma pessoa num plano: id de alguém que já existe, ou "new:N1" para uma pessoa nova. */
export type PlanRef = string;
export const isNewRef = (ref: PlanRef) => ref.startsWith("new:");

export const DESCRIBE_MAX = 3000;

export const describeInput = z.object({
  personId: z.string(),
  text: z.string().trim().min(3, "Escreva um pouco mais").max(DESCRIBE_MAX, "Texto demasiado longo"),
});

export const UPDATE_FIELDS = ["firstName", "lastName", "gender", "birthDate", "deathDate", "birthPlace", "deathPlace", "notes"] as const;
export type UpdateField = (typeof UPDATE_FIELDS)[number];

export interface PlanNewPerson {
  ref: PlanRef; // "new:N1"
  firstName: string;
  lastName: string | null;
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

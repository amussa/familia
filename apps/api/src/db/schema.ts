import type { Preferences } from "@familia/shared";
import { boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------- Better Auth ----------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// preferências de cada utilizador (formato, tema…), iguais em todos os dispositivos
export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<Preferences>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Notificações de atividade: uma subscrição por browser/telemóvel onde a pessoa as ativou. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // endereço do serviço de notificações do browser (único por dispositivo)
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("push_user_idx").on(t.userId)],
);

// ---------- Árvores ----------

export const roleEnum = pgEnum("role", ["owner", "editor", "viewer"]);
export const genderEnum = pgEnum("gender", ["male", "female", "unknown"]);

export const trees = pgTable("trees", {
  id: id(),
  name: text("name").notNull(),
  rootPersonId: text("root_person_id"),
  // link público e permanente para entrar na família (o dono pode gerar outro)
  joinToken: text("join_token").unique(),
  joinRole: roleEnum("join_role").notNull().default("editor"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  ...timestamps,
});

export const treeMembers = pgTable(
  "tree_members",
  {
    treeId: text("tree_id")
      .notNull()
      .references(() => trees.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.treeId, t.userId] })],
);

export const invites = pgTable("invites", {
  token: text("token").primaryKey(),
  treeId: text("tree_id")
    .notNull()
    .references(() => trees.id, { onDelete: "cascade" }),
  role: roleEnum("role").notNull(),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const persons = pgTable(
  "persons",
  {
    id: id(),
    treeId: text("tree_id")
      .notNull()
      .references(() => trees.id, { onDelete: "cascade" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    /** alcunha / nome por que é conhecido(a) na família, mostrado no cartão */
    nickname: text("nickname"),
    gender: genderEnum("gender").notNull().default("unknown"),
    birthDate: text("birth_date"),
    deathDate: text("death_date"),
    birthPlace: text("birth_place"),
    deathPlace: text("death_place"),
    notes: text("notes"),
    photoFile: text("photo_file"),
    ...timestamps,
  },
  (t) => [index("persons_tree_idx").on(t.treeId)],
);

/** Casal (ou progenitor único, ou progenitores desconhecidos). Os filhos descem da união. */
export const unions = pgTable(
  "unions",
  {
    id: id(),
    treeId: text("tree_id")
      .notNull()
      .references(() => trees.id, { onDelete: "cascade" }),
    partnerA: text("partner_a").references(() => persons.id, { onDelete: "set null" }),
    partnerB: text("partner_b").references(() => persons.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("unions_tree_idx").on(t.treeId)],
);

/** Cada pessoa tem no máximo uma união de origem (os seus pais). */
export const unionChildren = pgTable(
  "union_children",
  {
    unionId: text("union_id")
      .notNull()
      .references(() => unions.id, { onDelete: "cascade" }),
    childId: text("child_id")
      .notNull()
      .references(() => persons.id, { onDelete: "cascade" }),
    /** ordem entre irmãos: a ordem em que foram citados/acrescentados; editar nunca a muda */
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.unionId, t.childId] }), uniqueIndex("union_children_child_uq").on(t.childId)],
);

/**
 * Histórico de alterações. Nunca é apagado com as pessoas: guarda nomes em `meta`
 * para continuar legível depois de alguém ser removido da árvore.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    treeId: text("tree_id")
      .notNull()
      .references(() => trees.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    userName: text("user_name").notNull(),
    action: text("action").notNull(),
    // pessoa principal afetada e, nas ligações, a outra pessoa (sem FK: as pessoas podem ser apagadas)
    personId: text("person_id"),
    relatedPersonId: text("related_person_id"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_tree_idx").on(t.treeId, t.createdAt),
    index("audit_person_idx").on(t.personId),
    index("audit_related_idx").on(t.relatedPersonId),
  ],
);

/**
 * Texto original de cada descrição por IA, guardado sempre (mesmo que não seja confirmado),
 * com o plano devolvido pela IA e o que o utilizador confirmou. Sem interface: é para consulta do sistema.
 */
export const descriptions = pgTable(
  "descriptions",
  {
    id: id(),
    treeId: text("tree_id")
      .notNull()
      .references(() => trees.id, { onDelete: "cascade" }),
    // pessoa em foco (sem FK: a descrição continua a existir se a pessoa for apagada)
    personId: text("person_id").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    userName: text("user_name").notNull(),
    text: text("text").notNull(),
    model: text("model").notNull(),
    plan: jsonb("plan").$type<Record<string, unknown>>(),
    applied: jsonb("applied").$type<Record<string, unknown>>(),
    status: text("status").notNull().default("interpreted"), // interpreted | applied
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
  },
  (t) => [index("descriptions_tree_idx").on(t.treeId, t.createdAt)],
);

/** Factos sobre uma pessoa: profissão, onde viveu, estudos, religião, histórias… */
export const personFacts = pgTable(
  "person_facts",
  {
    id: id(),
    treeId: text("tree_id")
      .notNull()
      .references(() => trees.id, { onDelete: "cascade" }),
    personId: text("person_id")
      .notNull()
      .references(() => persons.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    text: text("text").notNull(),
    period: text("period"),
    place: text("place"),
    // de que descrição veio (para saber sempre a origem)
    descriptionId: text("description_id").references(() => descriptions.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("facts_person_idx").on(t.personId), index("facts_tree_idx").on(t.treeId)],
);

/** "Esqueci a senha": o pedido aparece aos donos das árvores de que a pessoa faz parte. */
export const passwordResetRequests = pgTable("password_reset_requests", {
  id: id(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  handledAt: timestamp("handled_at", { withTimezone: true }),
});

/** Link para escolher uma senha nova, criado pelo dono e enviado (ex.: por WhatsApp). */
export const passwordResetTokens = pgTable("password_reset_tokens", {
  token: text("token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Livro da família ----------

/** Cada PDF gerado do livro da família (um por dia com alterações, ou pedido pelo dono). */
export const bookEditions = pgTable(
  "book_editions",
  {
    id: id(),
    treeId: text("tree_id")
      .notNull()
      .references(() => trees.id, { onDelete: "cascade" }),
    /** caminho do PDF dentro de UPLOAD_DIR */
    file: text("file").notNull(),
    bytes: integer("bytes").notNull(),
    pages: integer("pages").notNull(),
    persons: integer("persons").notNull(),
    /** última alteração à árvore incluída nesta edição: só há edição nova se houver alterações depois */
    sourceAt: timestamp("source_at", { withTimezone: true }).notNull(),
    trigger: text("trigger").notNull(), // daily | manual
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("book_editions_tree_idx").on(t.treeId, t.createdAt)],
);

/**
 * Texto do livro escrito pela IA para cada pessoa, a partir das notas e factos. Só é escrito de novo
 * quando os dados de onde veio mudam (`hash`), para o livro não mudar nem custar a cada edição.
 */
export const bookTexts = pgTable("book_texts", {
  personId: text("person_id")
    .primaryKey()
    .references(() => persons.id, { onDelete: "cascade" }),
  treeId: text("tree_id")
    .notNull()
    .references(() => trees.id, { onDelete: "cascade" }),
  hash: text("hash").notNull(),
  story: text("story").notNull(),
  events: jsonb("events").$type<unknown[]>().notNull().default([]),
  model: text("model").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

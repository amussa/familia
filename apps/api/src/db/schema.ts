import { boolean, index, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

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

// ---------- Árvores ----------

export const roleEnum = pgEnum("role", ["owner", "editor", "viewer"]);
export const genderEnum = pgEnum("gender", ["male", "female", "unknown"]);

export const trees = pgTable("trees", {
  id: id(),
  name: text("name").notNull(),
  rootPersonId: text("root_person_id"),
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
    gender: genderEnum("gender").notNull().default("unknown"),
    birthDate: text("birth_date"),
    deathDate: text("death_date"),
    birthPlace: text("birth_place"),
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

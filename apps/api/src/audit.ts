import type { AuditAction, AuditEntry } from "@familia/shared";
import { fullName } from "@familia/shared";
import { inArray } from "drizzle-orm";
import type { Db, Tx } from "./db";
import { auditLog, persons } from "./db/schema";
import { activityHappened } from "./push";

type Executor = Db | Tx;

export async function audit(
  db: Executor,
  e: {
    treeId: string;
    user: { id: string; name: string };
    action: AuditAction;
    personId?: string | null;
    relatedPersonId?: string | null;
    meta?: AuditEntry["meta"];
  },
) {
  await db.insert(auditLog).values({
    treeId: e.treeId,
    userId: e.user.id,
    userName: e.user.name,
    action: e.action,
    personId: e.personId ?? null,
    relatedPersonId: e.relatedPersonId ?? null,
    meta: e.meta ?? {},
  });
  // os outros membros são avisados (as alterações de cada pessoa juntam-se numa notificação)
  activityHappened(e.treeId, e.user.id, e.action, e.meta ?? {});
}

/** Nomes atuais das pessoas, para guardar no histórico (continua legível se forem apagadas). */
export async function namesOf(db: Executor, ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return {} as Record<string, string>;
  const rows = await db
    .select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName })
    .from(persons)
    .where(inArray(persons.id, list));
  return Object.fromEntries(rows.map((r) => [r.id, fullName(r)])) as Record<string, string>;
}

const tracked = ["firstName", "lastName", "nickname", "gender", "birthDate", "deathDate", "birthPlace", "deathPlace", "notes"] as const;

/** Campos alterados: { campo: [antes, depois] } */
export function diff(before: Record<string, unknown>, patch: Record<string, unknown>) {
  const changes: Record<string, [unknown, unknown]> = {};
  for (const k of tracked) {
    if (!(k in patch)) continue;
    const a = before[k] ?? null;
    const b = patch[k] ?? null;
    if (a !== b) changes[k] = [a, b];
  }
  return changes;
}

export function toEntry(r: typeof auditLog.$inferSelect): AuditEntry {
  return {
    id: r.id,
    userId: r.userId,
    userName: r.userName,
    action: r.action as AuditAction,
    personId: r.personId,
    relatedPersonId: r.relatedPersonId,
    meta: r.meta as AuditEntry["meta"],
    createdAt: r.createdAt.toISOString(),
  };
}

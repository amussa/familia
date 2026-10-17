import { activityText, type AuditAction, type AuditEntry, type PushSubscriptionInput } from "@familia/shared";
import { and, asc, eq, gt, ne } from "drizzle-orm";
import webpush from "web-push";
import { db } from "./db";
import { auditLog, pushSubscriptions, treeMembers, trees } from "./db/schema";
import { env } from "./env";

// Notificações de atividade (Web Push). Sem chaves VAPID no .env ficam desligadas.
const enabled = !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
// contacto do remetente: tem de ser https: ou mailto:, e a Apple recusa localhost
if (enabled) webpush.setVapidDetails("https://familia.app.co.mz", env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);

/** Chave pública com que os browsers subscrevem; null quando as notificações estão desligadas. */
export const pushPublicKey = () => (enabled ? env.VAPID_PUBLIC_KEY : null);

/** Guarda a subscrição deste browser; se já existia (outra conta no mesmo telemóvel), passa a ser desta. */
export async function saveSubscription(userId: string, s: PushSubscriptionInput) {
  const keys = { p256dh: s.keys.p256dh, auth: s.keys.auth };
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: s.endpoint, ...keys })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, ...keys } });
}

export async function removeSubscription(userId: string, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

/** Notificação de teste para um dispositivo da própria pessoa: confirma que chegam. */
export async function sendTest(userId: string, endpoint: string) {
  const [d] = await db
    .select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
  if (!enabled || !d) return false;
  return send(d, JSON.stringify({ title: "Família", body: "As notificações estão a funcionar neste dispositivo.", url: "/", tag: "teste" }));
}

// ---------- atividade → notificação ----------

/** Mudanças na família que os outros membros querem saber (não as administrativas). */
const NOTIFY = new Set<AuditAction>([
  "tree.rename",
  "person.create",
  "person.update",
  "person.delete",
  "person.photo",
  "person.photo.delete",
  "relation.add",
  "relation.remove.parents",
  "relation.remove.partner",
  "relation.remove",
  "relation.change",
  "fact.add",
  "fact.delete",
  "member.join",
]);

/** Só a atividade real: a aplicada pela IA e a reconstruída depois do facto não contam. */
const notifies = (action: AuditAction, meta: AuditEntry["meta"]) => NOTIFY.has(action) && !meta.ai && !meta.backfilled;

// as alterações de cada pessoa juntam-se numa notificação: enviada quando pára de editar há 2 minutos,
// ou 10 minutos depois da primeira, se continuar
const IDLE_MS = 2 * 60_000;
const MAX_MS = 10 * 60_000;
const batches = new Map<string, { first: number; timer: NodeJS.Timeout }>();
// até onde já foi notificado, para a mesma alteração não entrar em duas notificações
const sentUntil = new Map<string, Date>();

/** Chamado a cada registo de atividade (audit). */
export function activityHappened(treeId: string, actorId: string, action: AuditAction, meta: AuditEntry["meta"]) {
  if (!enabled || !notifies(action, meta)) return;
  const key = `${treeId}|${actorId}`;
  const now = Date.now();
  const batch = batches.get(key);
  const first = batch?.first ?? now;
  if (batch) clearTimeout(batch.timer);
  const timer = setTimeout(() => {
    batches.delete(key);
    notify(key, treeId, actorId, first).catch((e) => console.error("Notificações:", e));
  }, Math.min(IDLE_MS, first + MAX_MS - now));
  timer.unref();
  batches.set(key, { first, timer });
}

async function notify(key: string, treeId: string, actorId: string, first: number) {
  // lê o que ficou gravado: uma alteração desfeita (transação anulada) não chega a ser notificada;
  // a hora do registo é a do início da transação, daí a margem antes da primeira alteração
  const since = new Date(Math.max(first - 60_000, sentUntil.get(key)?.getTime() ?? 0));
  const rows = await db
    .select({ action: auditLog.action, meta: auditLog.meta, userName: auditLog.userName, createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.treeId, treeId), eq(auditLog.userId, actorId), gt(auditLog.createdAt, since)))
    .orderBy(asc(auditLog.createdAt));
  if (!rows.length) return;
  sentUntil.set(key, rows[rows.length - 1].createdAt);
  const entries = rows
    .map((r) => ({ action: r.action as AuditAction, meta: r.meta as AuditEntry["meta"], userName: r.userName }))
    .filter((e) => notifies(e.action, e.meta));
  if (!entries.length) return;

  const devices = await db
    .select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
    .from(pushSubscriptions)
    .innerJoin(treeMembers, and(eq(treeMembers.userId, pushSubscriptions.userId), eq(treeMembers.treeId, treeId)))
    .where(ne(pushSubscriptions.userId, actorId));
  if (!devices.length) return;
  const [tree] = await db.select({ name: trees.name }).from(trees).where(eq(trees.id, treeId));
  const payload = JSON.stringify({
    title: tree?.name ?? "Família",
    body: activitySummary(entries),
    // abre a atividade desta árvore
    url: `/?arvore=${encodeURIComponent(treeId)}&actividade`,
    tag: `actividade-${treeId}`,
  });
  await Promise.all(devices.map((d) => send(d, payload)));
}

/** "Aissa adicionou Maria Momade" ou "Aissa fez 5 alterações: adicionou Maria; editou Pedro e mais 2". */
export function activitySummary(entries: Pick<AuditEntry, "action" | "meta" | "userName">[]) {
  const who = entries[entries.length - 1].userName.replace(/\s+/g, " ").trim();
  // editar a mesma pessoa várias vezes conta uma vez na frase
  const texts = [...new Set(entries.map(activityText))];
  if (texts.length === 1) return `${who} ${texts[0]}`;
  const rest = texts.length - 2;
  return `${who} fez ${entries.length} alterações: ${texts.slice(0, 2).join("; ")}${rest > 0 ? ` e mais ${rest}` : ""}`;
}

async function send(d: { id: string; endpoint: string; p256dh: string; auth: string }, payload: string) {
  try {
    await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 24 * 3600 });
    return true;
  } catch (e) {
    // o browser cancelou a subscrição (app desinstalada, dados apagados…): esquece-a
    if (e instanceof webpush.WebPushError && (e.statusCode === 404 || e.statusCode === 410)) {
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, d.id));
    } else {
      console.error("Notificação não enviada:", e instanceof webpush.WebPushError ? `${e.statusCode} ${e.body}` : e);
    }
    return false;
  }
}

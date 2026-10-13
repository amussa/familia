import type { Role } from "@familia/shared";
import { and, eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { auth, type AuthUser } from "./auth";
import { db } from "./db";
import { treeMembers } from "./db/schema";

export type AppEnv = { Variables: { user: AuthUser } };

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const s = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!s) throw new HTTPException(401, { message: "Sessão expirada" });
  c.set("user", s.user);
  await next();
});

const rank: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

/** Garante que o utilizador tem pelo menos `min` nesta árvore e devolve o papel real. */
export async function requireRole(userId: string, treeId: string, min: Role) {
  const [m] = await db
    .select({ role: treeMembers.role })
    .from(treeMembers)
    .where(and(eq(treeMembers.treeId, treeId), eq(treeMembers.userId, userId)));
  if (!m) throw new HTTPException(404, { message: "Árvore não encontrada" });
  if (rank[m.role] < rank[min]) throw new HTTPException(403, { message: "Sem permissão para editar" });
  return m.role;
}

import { displayIdentifier, identifierToEmail } from "@familia/shared";
import { and, eq, gt, isNull } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { setUserPassword } from "./auth";
import { db } from "./db";
import { passwordResetRequests, passwordResetTokens, treeMembers, trees, user } from "./db/schema";

// limite simples por IP para as rotas sem sessão
const hits = new Map<string, number[]>();
function limit(c: Context, max = 30, windowMs = 60_000) {
  const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-real-ip") ?? "local";
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new HTTPException(429, { message: "Demasiadas tentativas. Espere um minuto." });
  list.push(now);
  hits.set(ip, list);
}

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const r = schema.safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: "Dados inválidos" });
  return r.data;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0];

/** Rotas sem sessão: identificar a conta, link da família e nova senha. */
export const publicApi = new Hono()
  /** Telefone ou email → a conta existe? (para pedir a senha ou para criar conta) */
  .post("/identify", async (c) => {
    limit(c);
    const { identifier } = await body(c, z.object({ identifier: z.string().max(200) }));
    const id = identifierToEmail(identifier);
    if (!id) return c.json({ valid: false as const });
    const [u] = await db.select({ name: user.name }).from(user).where(eq(user.email, id.email));
    return c.json({ valid: true as const, kind: id.kind, email: id.email, exists: !!u, firstName: u ? firstName(u.name) : null });
  })

  /** Informação do link público da família (para mostrar antes de entrar). */
  .get("/join/:token", async (c) => {
    const [t] = await db
      .select({ name: trees.name, owner: user.name })
      .from(trees)
      .leftJoin(treeMembers, and(eq(treeMembers.treeId, trees.id), eq(treeMembers.role, "owner")))
      .leftJoin(user, eq(user.id, treeMembers.userId))
      .where(eq(trees.joinToken, c.req.param("token")));
    if (!t) throw new HTTPException(404, { message: "Este link já não é válido. Peça um link novo à família." });
    return c.json({ treeName: t.name, ownerName: t.owner ? firstName(t.owner) : null });
  })

  /** "Esqueci a senha": regista o pedido para o dono da família tratar. */
  .post("/password/request", async (c) => {
    limit(c, 10);
    const { identifier } = await body(c, z.object({ identifier: z.string().max(200) }));
    const id = identifierToEmail(identifier);
    const [u] = id ? await db.select({ id: user.id }).from(user).where(eq(user.email, id.email)) : [];
    if (u) {
      const [pending] = await db
        .select({ id: passwordResetRequests.id })
        .from(passwordResetRequests)
        .where(and(eq(passwordResetRequests.userId, u.id), isNull(passwordResetRequests.handledAt)));
      if (!pending) await db.insert(passwordResetRequests).values({ userId: u.id });
    }
    // a resposta é a mesma quer a conta exista quer não
    return c.json({ ok: true });
  })

  /** Link de nova senha: de quem é? */
  .get("/password/:token", async (c) => {
    const [r] = await db
      .select({ name: user.name, email: user.email })
      .from(passwordResetTokens)
      .innerJoin(user, eq(user.id, passwordResetTokens.userId))
      .where(
        and(
          eq(passwordResetTokens.token, c.req.param("token")),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, new Date()),
        ),
      );
    if (!r) throw new HTTPException(404, { message: "Este link já foi usado ou expirou. Peça um novo à família." });
    return c.json({ firstName: firstName(r.name), identifier: displayIdentifier(r.email) });
  })

  /** Define a nova senha; devolve o email técnico para o cliente entrar logo a seguir. */
  .post("/password/:token", async (c) => {
    limit(c, 10);
    const { password } = await body(c, z.object({ password: z.string().min(1).max(128) }));
    const [t] = await db
      .select()
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.token, c.req.param("token")),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, new Date()),
        ),
      );
    if (!t) throw new HTTPException(404, { message: "Este link já foi usado ou expirou. Peça um novo à família." });
    await setUserPassword(t.userId, password);
    await db.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.token, t.token));
    await db
      .update(passwordResetRequests)
      .set({ handledAt: new Date() })
      .where(and(eq(passwordResetRequests.userId, t.userId), isNull(passwordResetRequests.handledAt)));
    const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, t.userId));
    return c.json({ email: u.email });
  });

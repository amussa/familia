import { inviteInput, personPatch, relationInput, treeInput, type Member, type TreeGraph, type TreeSummary } from "@familia/shared";
import { and, eq, gt, or } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { requireRole, requireUser, type AppEnv } from "./access";
import { db } from "./db";
import { invites, persons, treeMembers, trees, unionChildren, unions, user } from "./db/schema";
import { env } from "./env";
import { applyRelation, badRequest, cleanupUnions, loadGraph } from "./graph";

function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const r = schema.safeParse(data);
  if (!r.success) badRequest(r.error.issues[0]?.message ?? "Dados inválidos");
  return r.data;
}

async function graphResponse(treeId: string, role: TreeSummary["role"]): Promise<TreeGraph> {
  const [t] = await db.select().from(trees).where(eq(trees.id, treeId));
  const g = await loadGraph(db, treeId);
  return { tree: { id: t.id, name: t.name, role, rootPersonId: t.rootPersonId }, ...g };
}

async function personTree(personId: string) {
  const [p] = await db.select().from(persons).where(eq(persons.id, personId));
  if (!p) throw new HTTPException(404, { message: "Pessoa não encontrada" });
  return p;
}

export const api = new Hono<AppEnv>()
  .use(requireUser)

  // ---------- Árvores ----------
  .get("/trees", async (c) => {
    const rows = await db
      .select({ id: trees.id, name: trees.name, role: treeMembers.role, rootPersonId: trees.rootPersonId })
      .from(treeMembers)
      .innerJoin(trees, eq(trees.id, treeMembers.treeId))
      .where(eq(treeMembers.userId, c.var.user.id))
      .orderBy(trees.createdAt);
    return c.json(rows satisfies TreeSummary[]);
  })

  .post("/trees", async (c) => {
    const { name } = parse(treeInput, await c.req.json());
    const t = await db.transaction(async (tx) => {
      const [t] = await tx.insert(trees).values({ name, createdBy: c.var.user.id }).returning();
      await tx.insert(treeMembers).values({ treeId: t.id, userId: c.var.user.id, role: "owner" });
      return t;
    });
    return c.json({ id: t.id, name: t.name, role: "owner", rootPersonId: null } satisfies TreeSummary, 201);
  })

  .get("/trees/:id", async (c) => {
    const role = await requireRole(c.var.user.id, c.req.param("id"), "viewer");
    return c.json(await graphResponse(c.req.param("id"), role));
  })

  .patch("/trees/:id", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "owner");
    const { name } = parse(treeInput, await c.req.json());
    await db.update(trees).set({ name }).where(eq(trees.id, treeId));
    return c.json({ ok: true });
  })

  // ---------- Pessoas e ligações ----------
  /** Primeira pessoa da árvore (ou pessoa solta). */
  .post("/trees/:id/persons", async (c) => {
    const treeId = c.req.param("id");
    const role = await requireRole(c.var.user.id, treeId, "editor");
    const input = parse(personPatch.required({ firstName: true }), await c.req.json());
    const [p] = await db.insert(persons).values({ ...input, treeId }).returning({ id: persons.id });
    const [t] = await db.select().from(trees).where(eq(trees.id, treeId));
    if (!t.rootPersonId) await db.update(trees).set({ rootPersonId: p.id }).where(eq(trees.id, treeId));
    return c.json({ personId: p.id, graph: await graphResponse(treeId, role) }, 201);
  })

  .post("/trees/:id/relations", async (c) => {
    const treeId = c.req.param("id");
    const role = await requireRole(c.var.user.id, treeId, "editor");
    const input = parse(relationInput, await c.req.json());
    const personId = await db.transaction((tx) => applyRelation(tx, treeId, input));
    return c.json({ personId, graph: await graphResponse(treeId, role) });
  })

  .patch("/persons/:id", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    const input = parse(personPatch, await c.req.json());
    await db.update(persons).set(input).where(eq(persons.id, p.id));
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  .delete("/persons/:id", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    await db.transaction(async (tx) => {
      await tx.delete(persons).where(eq(persons.id, p.id));
      await cleanupUnions(tx, p.treeId);
      const [t] = await tx.select().from(trees).where(eq(trees.id, p.treeId));
      if (t.rootPersonId === p.id) {
        const [next] = await tx.select({ id: persons.id }).from(persons).where(eq(persons.treeId, p.treeId)).limit(1);
        await tx.update(trees).set({ rootPersonId: next?.id ?? null }).where(eq(trees.id, p.treeId));
      }
    });
    if (p.photoFile) await unlink(path.join(env.UPLOAD_DIR, p.photoFile)).catch(() => {});
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  /** Desliga a pessoa dos seus pais. */
  .delete("/persons/:id/parents", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    await db.transaction(async (tx) => {
      await tx.delete(unionChildren).where(eq(unionChildren.childId, p.id));
      await cleanupUnions(tx, p.treeId);
    });
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  /** Remove o cônjuge `partnerId` da união com a pessoa (os filhos ficam com a pessoa). */
  .delete("/persons/:id/partners/:partnerId", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    const other = c.req.param("partnerId");
    await db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(unions)
        .where(
          and(
            eq(unions.treeId, p.treeId),
            or(and(eq(unions.partnerA, p.id), eq(unions.partnerB, other)), and(eq(unions.partnerA, other), eq(unions.partnerB, p.id))),
          ),
        );
      for (const u of rows) {
        const slot = u.partnerA === other ? { partnerA: null } : { partnerB: null };
        await tx.update(unions).set(slot).where(eq(unions.id, u.id));
      }
      await cleanupUnions(tx, p.treeId);
    });
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  .post("/trees/:id/root/:personId", async (c) => {
    const treeId = c.req.param("id");
    const role = await requireRole(c.var.user.id, treeId, "editor");
    const p = await personTree(c.req.param("personId"));
    if (p.treeId !== treeId) badRequest("Pessoa não pertence a esta árvore");
    await db.update(trees).set({ rootPersonId: p.id }).where(eq(trees.id, treeId));
    return c.json({ graph: await graphResponse(treeId, role) });
  })

  // ---------- Fotos ----------
  .post("/persons/:id/photo", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) badRequest("Ficheiro em falta");
    if (file.size > 15 * 1024 * 1024) badRequest("Imagem demasiado grande (máx. 15 MB)");
    let out: Buffer;
    try {
      out = await sharp(Buffer.from(await file.arrayBuffer()))
        .rotate()
        .resize(400, 400, { fit: "cover", position: "attention" })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      badRequest("Formato de imagem não suportado");
    }
    const name = `${p.id}-${Date.now()}.webp`;
    await mkdir(env.UPLOAD_DIR, { recursive: true });
    await writeFile(path.join(env.UPLOAD_DIR, name), out);
    await db.update(persons).set({ photoFile: name }).where(eq(persons.id, p.id));
    if (p.photoFile) await unlink(path.join(env.UPLOAD_DIR, p.photoFile)).catch(() => {});
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  .delete("/persons/:id/photo", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    await db.update(persons).set({ photoFile: null }).where(eq(persons.id, p.id));
    if (p.photoFile) await unlink(path.join(env.UPLOAD_DIR, p.photoFile)).catch(() => {});
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  .get("/persons/:id/photo", async (c) => {
    const p = await personTree(c.req.param("id"));
    await requireRole(c.var.user.id, p.treeId, "viewer");
    if (!p.photoFile) throw new HTTPException(404, { message: "Sem foto" });
    const data = await readFile(path.join(env.UPLOAD_DIR, p.photoFile)).catch(() => null);
    if (!data) throw new HTTPException(404, { message: "Sem foto" });
    return c.body(new Uint8Array(data), 200, {
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=31536000, immutable",
    });
  })

  // ---------- Membros e convites ----------
  .get("/trees/:id/members", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "viewer");
    const rows = await db
      .select({ userId: user.id, name: user.name, email: user.email, role: treeMembers.role })
      .from(treeMembers)
      .innerJoin(user, eq(user.id, treeMembers.userId))
      .where(eq(treeMembers.treeId, treeId));
    return c.json(rows satisfies Member[]);
  })

  .delete("/trees/:id/members/:userId", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "owner");
    if (c.req.param("userId") === c.var.user.id) badRequest("Não se pode remover a si próprio");
    await db
      .delete(treeMembers)
      .where(and(eq(treeMembers.treeId, treeId), eq(treeMembers.userId, c.req.param("userId"))));
    return c.json({ ok: true });
  })

  .post("/trees/:id/invites", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "owner");
    const { role } = parse(inviteInput, await c.req.json().catch(() => ({})));
    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 14 * 24 * 3600 * 1000);
    await db.insert(invites).values({ token, treeId, role, createdBy: c.var.user.id, expiresAt });
    return c.json({ url: `${env.APP_URL}/convite/${token}`, expiresAt });
  })

  .get("/invites/:token", async (c) => {
    const [inv] = await db
      .select({ treeId: invites.treeId, treeName: trees.name, role: invites.role, inviter: user.name, expiresAt: invites.expiresAt })
      .from(invites)
      .innerJoin(trees, eq(trees.id, invites.treeId))
      .leftJoin(user, eq(user.id, invites.createdBy))
      .where(eq(invites.token, c.req.param("token")));
    if (!inv) throw new HTTPException(404, { message: "Convite inválido ou expirado" });
    // quem já pertence à árvore entra direto, mesmo que o convite tenha expirado
    const [member] = await db
      .select({ role: treeMembers.role })
      .from(treeMembers)
      .where(and(eq(treeMembers.treeId, inv.treeId), eq(treeMembers.userId, c.var.user.id)));
    if (member) return c.json({ alreadyMember: true as const, treeId: inv.treeId, treeName: inv.treeName });
    if (inv.expiresAt <= new Date()) throw new HTTPException(404, { message: "Convite inválido ou expirado" });
    return c.json({ alreadyMember: false as const, treeName: inv.treeName, role: inv.role, inviter: inv.inviter });
  })

  .post("/invites/:token/accept", async (c) => {
    const [inv] = await db
      .select()
      .from(invites)
      .where(and(eq(invites.token, c.req.param("token")), gt(invites.expiresAt, new Date())));
    if (!inv) throw new HTTPException(404, { message: "Convite inválido ou expirado" });
    // não rebaixa quem já é membro
    await db
      .insert(treeMembers)
      .values({ treeId: inv.treeId, userId: c.var.user.id, role: inv.role })
      .onConflictDoNothing();
    return c.json({ treeId: inv.treeId });
  });

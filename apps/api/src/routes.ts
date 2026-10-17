import {
  fullName,
  displayIdentifier,
  inviteInput,
  joinLinkInput,
  personPatch,
  preferencesInput,
  pushSubscriptionInput,
  type Preferences,
  RELATIONS,
  applyPlanInput,
  describeInput,
  isNewRef,
  type Relation,
  relationChangeInput,
  relationInput,
  treeInput,
  type AuditEntry,
  type Contributor,
  type DescribePlan,
  type PersonFact,
  type Member,
  type TreeGraph,
  type TreeSummary,
} from "@familia/shared";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { requireRole, requireUser, type AppEnv } from "./access";
import { db } from "./db";
import { audit, diff, namesOf, toEntry } from "./audit";
import {
  auditLog,
  descriptions,
  invites,
  passwordResetRequests,
  passwordResetTokens,
  personFacts,
  persons,
  treeMembers,
  trees,
  unionChildren,
  unions,
  user,
  userPreferences,
} from "./db/schema";
import { env } from "./env";
import { aiEnabled, checkRate, interpret, MODEL } from "./ai";
import { bookStatus, buildEdition, editionFile } from "./book";
import { pushPublicKey, removeSubscription, saveSubscription, sendTest } from "./push";
import { applyRelation, badRequest, cleanupUnions, loadFacts, loadGraph, relationExists, removeRelation } from "./graph";

function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const r = schema.safeParse(data);
  if (!r.success) badRequest(r.error.issues[0]?.message ?? "Dados inválidos");
  return r.data;
}

async function graphResponse(treeId: string, role: TreeSummary["role"]): Promise<TreeGraph> {
  const [t] = await db.select().from(trees).where(eq(trees.id, treeId));
  const [g, facts] = await Promise.all([loadGraph(db, treeId), loadFacts(treeId)]);
  return { tree: { id: t.id, name: t.name, role, rootPersonId: t.rootPersonId }, aiEnabled: aiEnabled(), facts, ...g };
}

async function ensureJoinLink(treeId: string) {
  let [t] = await db.select({ token: trees.joinToken, role: trees.joinRole }).from(trees).where(eq(trees.id, treeId));
  if (!t.token) {
    const token = randomBytes(12).toString("base64url");
    await db.update(trees).set({ joinToken: token }).where(eq(trees.id, treeId));
    t = { ...t, token };
  }
  return { url: `${env.APP_URL}/familia/${t.token}`, role: t.role };
}

/** Membros da árvore com pedido de senha nova por tratar. */
async function pendingResetUsers(treeId: string) {
  const rows = await db
    .select({ userId: passwordResetRequests.userId })
    .from(passwordResetRequests)
    .innerJoin(treeMembers, and(eq(treeMembers.userId, passwordResetRequests.userId), eq(treeMembers.treeId, treeId)))
    .where(isNull(passwordResetRequests.handledAt));
  return new Set(rows.map((r) => r.userId));
}

async function personTree(personId: string) {
  const [p] = await db.select().from(persons).where(eq(persons.id, personId));
  if (!p) throw new HTTPException(404, { message: "Pessoa não encontrada" });
  return p;
}

export const api = new Hono<AppEnv>()
  .use(requireUser)

  // ---------- Preferências (da conta, iguais em todos os dispositivos) ----------
  .get("/me/preferences", async (c) => {
    const [row] = await db.select({ data: userPreferences.data }).from(userPreferences).where(eq(userPreferences.userId, c.var.user.id));
    return c.json<Preferences>(row?.data ?? {});
  })

  .patch("/me/preferences", async (c) => {
    const patch = parse(preferencesInput, await c.req.json());
    // junta às que já estavam guardadas
    const [row] = await db
      .insert(userPreferences)
      .values({ userId: c.var.user.id, data: patch })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: { data: sql`${userPreferences.data} || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() },
      })
      .returning({ data: userPreferences.data });
    return c.json<Preferences>(row.data);
  })

  // ---------- Notificações (por browser/telemóvel) ----------
  .get("/push/key", (c) => c.json({ publicKey: pushPublicKey() }))

  .post("/push/subscribe", async (c) => {
    await saveSubscription(c.var.user.id, parse(pushSubscriptionInput, await c.req.json()));
    return c.json({ ok: true });
  })

  .post("/push/unsubscribe", async (c) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().max(2000) }), await c.req.json());
    await removeSubscription(c.var.user.id, endpoint);
    return c.json({ ok: true });
  })

  .post("/push/test", async (c) => {
    const { endpoint } = parse(z.object({ endpoint: z.string().max(2000) }), await c.req.json());
    return c.json({ ok: await sendTest(c.var.user.id, endpoint) });
  })

  // ---------- Árvores ----------
  .get("/trees", async (c) => {
    const rows = await db
      .select({ id: trees.id, name: trees.name, role: treeMembers.role, rootPersonId: trees.rootPersonId })
      .from(treeMembers)
      .innerJoin(trees, eq(trees.id, treeMembers.treeId))
      .where(eq(treeMembers.userId, c.var.user.id))
      .orderBy(trees.createdAt);
    // o dono vê quantos membros pediram uma senha nova
    const out: TreeSummary[] = await Promise.all(
      rows.map(async (t) => (t.role === "owner" ? { ...t, pendingResets: (await pendingResetUsers(t.id)).size } : t)),
    );
    return c.json(out);
  })

  .post("/trees", async (c) => {
    const { name } = parse(treeInput, await c.req.json());
    const t = await db.transaction(async (tx) => {
      const [t] = await tx.insert(trees).values({ name, createdBy: c.var.user.id }).returning();
      await tx.insert(treeMembers).values({ treeId: t.id, userId: c.var.user.id, role: "owner" });
      await audit(tx, { treeId: t.id, user: c.var.user, action: "tree.create", meta: { name } });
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
    await db.transaction(async (tx) => {
      const [before] = await tx.select({ name: trees.name }).from(trees).where(eq(trees.id, treeId));
      if (before.name === name) return;
      await tx.update(trees).set({ name }).where(eq(trees.id, treeId));
      await audit(tx, { treeId, user: c.var.user, action: "tree.rename", meta: { from: before.name, to: name } });
    });
    return c.json({ ok: true });
  })

  // ---------- Pessoas e ligações ----------
  /** Primeira pessoa da árvore (ou pessoa solta). */
  .post("/trees/:id/persons", async (c) => {
    const treeId = c.req.param("id");
    const role = await requireRole(c.var.user.id, treeId, "editor");
    const input = parse(personPatch.required({ firstName: true }), await c.req.json());
    const p = await db.transaction(async (tx) => {
      // só a primeira pessoa da árvore recebe a estrela automaticamente
      const [first] = await tx.select({ id: persons.id }).from(persons).where(eq(persons.treeId, treeId)).limit(1);
      const [p] = await tx.insert(persons).values({ ...input, treeId }).returning({ id: persons.id });
      if (!first) await tx.update(trees).set({ rootPersonId: p.id }).where(eq(trees.id, treeId));
      await audit(tx, { treeId, user: c.var.user, action: "person.create", personId: p.id, meta: { personName: fullName(input) } });
      return p;
    });
    return c.json({ personId: p.id, graph: await graphResponse(treeId, role) }, 201);
  })

  .post("/trees/:id/relations", async (c) => {
    const treeId = c.req.param("id");
    const role = await requireRole(c.var.user.id, treeId, "editor");
    const input = parse(relationInput, await c.req.json());
    const personId = await db.transaction(async (tx) => {
      const other = await applyRelation(tx, treeId, input);
      const names = await namesOf(tx, [other, input.personId]);
      await audit(tx, {
        treeId,
        user: c.var.user,
        // pessoa nova já ligada, ou ligação entre duas pessoas que já existiam
        action: input.existingId ? "relation.add" : "person.create",
        personId: other,
        relatedPersonId: input.personId,
        meta: { relation: input.relation, personName: names[other], relatedName: names[input.personId] },
      });
      return other;
    });
    return c.json({ personId, graph: await graphResponse(treeId, role) });
  })

  .patch("/persons/:id", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    const input = parse(personPatch, await c.req.json());
    const changes = diff(p, input);
    if (Object.keys(changes).length) {
      await db.transaction(async (tx) => {
        await tx.update(persons).set(input).where(eq(persons.id, p.id));
        await audit(tx, {
          treeId: p.treeId,
          user: c.var.user,
          action: "person.update",
          personId: p.id,
          meta: { personName: fullName({ ...p, ...input }), changes },
        });
      });
    }
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  .delete("/persons/:id", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    await db.transaction(async (tx) => {
      await audit(tx, {
        treeId: p.treeId,
        user: c.var.user,
        action: "person.delete",
        personId: p.id,
        meta: { personName: fullName(p), changes: diff({}, p) },
      });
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
      const [pu] = await tx
        .select({ a: unions.partnerA, b: unions.partnerB })
        .from(unionChildren)
        .innerJoin(unions, eq(unions.id, unionChildren.unionId))
        .where(eq(unionChildren.childId, p.id));
      if (!pu) return;
      const names = await namesOf(tx, [pu.a, pu.b]);
      await tx.delete(unionChildren).where(eq(unionChildren.childId, p.id));
      await cleanupUnions(tx, p.treeId);
      await audit(tx, {
        treeId: p.treeId,
        user: c.var.user,
        action: "relation.remove.parents",
        personId: p.id,
        meta: { personName: fullName(p), parents: Object.values(names) },
      });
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
      if (rows.length) {
        const names = await namesOf(tx, [other]);
        await audit(tx, {
          treeId: p.treeId,
          user: c.var.user,
          action: "relation.remove.partner",
          personId: p.id,
          relatedPersonId: other,
          meta: { personName: fullName(p), relatedName: names[other] },
        });
      }
    });
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  /** Remove uma relação concreta: :otherId é `relation` de :id. */
  .delete("/persons/:id/relations/:otherId", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    const otherId = c.req.param("otherId");
    const relation = parse(z.enum(RELATIONS), c.req.query("relation"));
    await db.transaction(async (tx) => {
      const names = await namesOf(tx, [p.id, otherId]);
      await removeRelation(tx, p.treeId, p.id, otherId, relation);
      await audit(tx, {
        treeId: p.treeId,
        user: c.var.user,
        action: "relation.remove",
        personId: otherId,
        relatedPersonId: p.id,
        meta: { relation, personName: names[otherId], relatedName: names[p.id] },
      });
    });
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  /** Corrige o tipo de relação (ex.: estava como filho, é irmão). Tudo ou nada. */
  .post("/persons/:id/relations/:otherId/change", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    const otherId = c.req.param("otherId");
    const { from, to } = parse(relationChangeInput, await c.req.json());
    if (from === to) badRequest("Escolha uma relação diferente");
    await db.transaction(async (tx) => {
      const names = await namesOf(tx, [p.id, otherId]);
      // a ligação pai/mãe ↔ filho estava errada: o filho sai da união toda, porque o outro progenitor
      // (cônjuge de quem estava como pai/mãe) também não o é (ficaria acima e abaixo da mesma pessoa)
      await removeRelation(tx, p.treeId, p.id, otherId, from, { wholeUnion: true });
      await applyRelation(tx, p.treeId, { relation: to, personId: p.id, existingId: otherId });
      await audit(tx, {
        treeId: p.treeId,
        user: c.var.user,
        action: "relation.change",
        personId: otherId,
        relatedPersonId: p.id,
        meta: { relation: from, newRelation: to, personName: names[otherId], relatedName: names[p.id] },
      });
    });
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  /** Tira a estrela de pessoa principal (a árvore fica sem pessoa principal). */
  .delete("/trees/:id/root", async (c) => {
    const treeId = c.req.param("id");
    const role = await requireRole(c.var.user.id, treeId, "editor");
    const [t] = await db.select({ root: trees.rootPersonId }).from(trees).where(eq(trees.id, treeId));
    if (t.root) {
      const names = await namesOf(db, [t.root]);
      await db.transaction(async (tx) => {
        await tx.update(trees).set({ rootPersonId: null }).where(eq(trees.id, treeId));
        await audit(tx, { treeId, user: c.var.user, action: "person.root.remove", personId: t.root, meta: { personName: names[t.root!] } });
      });
    }
    return c.json({ graph: await graphResponse(treeId, role) });
  })

  // ---------- Descrição por IA ----------
  /** Interpreta a descrição e devolve um plano para o utilizador confirmar. Não grava nada. */
  .post("/trees/:id/describe", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "editor");
    const input = parse(describeInput, await c.req.json());
    const g = await loadGraph(db, treeId);
    const focus = g.persons.find((p) => p.id === input.personId);
    if (!focus) badRequest("Pessoa não encontrada");
    checkRate(c.var.user.id);
    const writer = c.var.user.name.replace(/\s+/g, " ");
    const { plan, raw } = await interpret(g, await loadFacts(treeId), focus, input.text, writer);
    // o texto original fica sempre guardado, com o que a IA devolveu (mesmo que nunca seja confirmado)
    const [d] = await db
      .insert(descriptions)
      .values({ treeId, personId: focus.id, userId: c.var.user.id, userName: writer, text: input.text, model: MODEL, plan: { raw, resolved: plan } })
      .returning({ id: descriptions.id });
    return c.json({ ...plan, descriptionId: d.id } satisfies DescribePlan);
  })

  /** Aplica o plano confirmado (possivelmente editado) numa única transação. */
  .post("/trees/:id/describe/apply", async (c) => {
    const treeId = c.req.param("id");
    const role = await requireRole(c.var.user.id, treeId, "editor");
    const input = parse(applyPlanInput, await c.req.json());
    const [desc] = await db
      .select()
      .from(descriptions)
      .where(and(eq(descriptions.id, input.descriptionId), eq(descriptions.treeId, treeId)));
    if (!desc) badRequest("Descrição não encontrada");
    if (desc.status === "applied") badRequest("Esta descrição já foi confirmada");
    const result = await db.transaction(async (tx) => {
      const inTree = new Set((await tx.select({ id: persons.id }).from(persons).where(eq(persons.treeId, treeId))).map((p) => p.id));
      if (!inTree.has(input.personId)) badRequest("Pessoa não encontrada");
      const note = "Pela descrição";
      const ids = new Map<string, string>();
      let created = 0;
      for (const np of input.newPeople) {
        if (np.mergeInto) {
          if (!inTree.has(np.mergeInto)) badRequest("Pessoa não encontrada");
          ids.set(np.ref, np.mergeInto);
          continue;
        }
        const { ref: _r, mergeInto: _m, ...data } = np;
        const [p] = await tx.insert(persons).values({ ...data, treeId }).returning({ id: persons.id });
        ids.set(np.ref, p.id);
        inTree.add(p.id);
        created++;
        await audit(tx, { treeId, user: c.var.user, action: "person.create", personId: p.id, meta: { personName: fullName(data), note, ai: true } });
      }
      const resolve = (ref: string) => {
        const id = isNewRef(ref) ? ids.get(ref) : ref;
        if (!id || !inTree.has(id)) badRequest("O plano refere uma pessoa que não existe");
        return id;
      };
      // casais primeiro, depois pais/filhos (os casais duplicados fundem-se), depois irmãos
      const order: Record<Relation, number> = { partner: 0, parent: 1, child: 1, sibling: 2 };
      const rels = input.relations.map((r) => ({ who: resolve(r.who), is: r.is, of: resolve(r.of) })).sort((a, b) => order[a.is] - order[b.is]);
      let linked = 0;
      let skipped = 0;
      for (const r of rels) {
        if (r.who === r.of) continue;
        if (await relationExists(tx, treeId, r.who, r.is, r.of)) {
          skipped++;
          continue;
        }
        // "who é filho de of" aplica-se como "of é pai/mãe de who" (permite juntar o segundo progenitor)
        const step = r.is === "child" ? { personId: r.who, relation: "parent" as const, existingId: r.of } : { personId: r.of, relation: r.is, existingId: r.who };
        const names = await namesOf(tx, [step.personId, step.existingId]);
        try {
          await applyRelation(tx, treeId, step);
        } catch (e) {
          if (e instanceof HTTPException && e.status === 400)
            badRequest(`${names[r.who] ?? "?"} → ${names[r.of] ?? "?"}: ${e.message}`);
          throw e;
        }
        linked++;
        await audit(tx, {
          treeId,
          user: c.var.user,
          action: "relation.add",
          personId: step.existingId,
          relatedPersonId: step.personId,
          meta: { relation: step.relation, personName: names[step.existingId], relatedName: names[step.personId], note, ai: true },
        });
      }
      let updated = 0;
      for (const u of input.updates) {
        const id = resolve(u.personId);
        const [before] = await tx.select().from(persons).where(eq(persons.id, id));
        // notas acrescentam-se às que já existem em vez de as substituir
        const value = u.field === "notes" && before.notes && u.value ? `${before.notes}\n${u.value}` : u.value;
        const patch = parse(personPatch, { [u.field]: value });
        const changes = diff(before, patch);
        if (!Object.keys(changes).length) continue;
        await tx.update(persons).set(patch).where(eq(persons.id, id));
        updated++;
        await audit(tx, {
          treeId,
          user: c.var.user,
          action: "person.update",
          personId: id,
          meta: { personName: fullName({ ...before, ...patch }), changes, note, ai: true },
        });
      }
      let factsAdded = 0;
      for (const f of input.facts) {
        const id = resolve(f.who);
        await tx.insert(personFacts).values({
          treeId,
          personId: id,
          kind: f.kind,
          text: f.text,
          period: f.period,
          place: f.place,
          descriptionId: desc.id,
          createdBy: c.var.user.id,
        });
        factsAdded++;
        const names = await namesOf(tx, [id]);
        await audit(tx, {
          treeId,
          user: c.var.user,
          action: "fact.add",
          personId: id,
          meta: { personName: names[id], fact: { kind: f.kind, text: f.text, period: f.period, place: f.place }, note, ai: true },
        });
      }
      await tx
        .update(descriptions)
        .set({ status: "applied", appliedAt: new Date(), applied: input as unknown as Record<string, unknown> })
        .where(eq(descriptions.id, desc.id));
      const focusName = (await namesOf(tx, [input.personId]))[input.personId];
      await audit(tx, {
        treeId,
        user: c.var.user,
        action: "describe.apply",
        personId: input.personId,
        meta: { personName: focusName, note: input.text.slice(0, 500), ai: true },
      });
      return { created, linked, skipped, updated, facts: factsAdded };
    });
    return c.json({ ...result, graph: await graphResponse(treeId, role) });
  })

  /** Apaga um facto (profissão, onde viveu, história…). */
  .delete("/facts/:id", async (c) => {
    const [f] = await db.select().from(personFacts).where(eq(personFacts.id, c.req.param("id")));
    if (!f) throw new HTTPException(404, { message: "Facto não encontrado" });
    const role = await requireRole(c.var.user.id, f.treeId, "editor");
    await db.transaction(async (tx) => {
      const names = await namesOf(tx, [f.personId]);
      await tx.delete(personFacts).where(eq(personFacts.id, f.id));
      await audit(tx, {
        treeId: f.treeId,
        user: c.var.user,
        action: "fact.delete",
        personId: f.personId,
        meta: { personName: names[f.personId], fact: { kind: f.kind as PersonFact["kind"], text: f.text, period: f.period, place: f.place } },
      });
    });
    return c.json({ graph: await graphResponse(f.treeId, role) });
  })

  .post("/trees/:id/root/:personId", async (c) => {
    const treeId = c.req.param("id");
    const role = await requireRole(c.var.user.id, treeId, "editor");
    const p = await personTree(c.req.param("personId"));
    if (p.treeId !== treeId) badRequest("Pessoa não pertence a esta árvore");
    await db.update(trees).set({ rootPersonId: p.id }).where(eq(trees.id, treeId));
    await audit(db, { treeId, user: c.var.user, action: "person.root", personId: p.id, meta: { personName: fullName(p) } });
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
    await audit(db, { treeId: p.treeId, user: c.var.user, action: "person.photo", personId: p.id, meta: { personName: fullName(p) } });
    if (p.photoFile) await unlink(path.join(env.UPLOAD_DIR, p.photoFile)).catch(() => {});
    return c.json({ graph: await graphResponse(p.treeId, role) });
  })

  .delete("/persons/:id/photo", async (c) => {
    const p = await personTree(c.req.param("id"));
    const role = await requireRole(c.var.user.id, p.treeId, "editor");
    await db.update(persons).set({ photoFile: null }).where(eq(persons.id, p.id));
    if (p.photoFile) await audit(db, { treeId: p.treeId, user: c.var.user, action: "person.photo.delete", personId: p.id, meta: { personName: fullName(p) } });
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
    const role = await requireRole(c.var.user.id, treeId, "viewer");
    const rows = await db
      .select({ userId: user.id, name: user.name, email: user.email, role: treeMembers.role })
      .from(treeMembers)
      .innerJoin(user, eq(user.id, treeMembers.userId))
      .where(eq(treeMembers.treeId, treeId));
    const pending = role === "owner" ? await pendingResetUsers(treeId) : new Set<string>();
    return c.json(
      rows.map(({ email, ...m }) => ({ ...m, identifier: displayIdentifier(email), resetRequested: pending.has(m.userId) })) satisfies Member[],
    );
  })

  /** Link para um membro escolher uma senha nova (o dono envia-o, ex.: por WhatsApp). */
  .post("/trees/:id/members/:userId/password-link", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "owner");
    const target = c.req.param("userId");
    const [m] = await db
      .select({ name: user.name })
      .from(treeMembers)
      .innerJoin(user, eq(user.id, treeMembers.userId))
      .where(and(eq(treeMembers.treeId, treeId), eq(treeMembers.userId, target)));
    if (!m) throw new HTTPException(404, { message: "Membro não encontrado" });
    const token = randomBytes(18).toString("base64url");
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    await db.insert(passwordResetTokens).values({ token, userId: target, createdBy: c.var.user.id, expiresAt });
    await audit(db, { treeId, user: c.var.user, action: "member.password_link", meta: { memberName: m.name } });
    return c.json({ url: `${env.APP_URL}/nova-senha/${token}`, expiresAt });
  })

  // ---------- Link público da família ----------
  /** Link permanente para entrar na família (criado na primeira vez que alguém o pede). Qualquer membro o pode partilhar. */
  .get("/trees/:id/join-link", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "viewer");
    return c.json(await ensureJoinLink(treeId));
  })

  /** Muda o papel de quem entra pelo link, ou gera um link novo (o antigo deixa de funcionar). */
  .post("/trees/:id/join-link", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "owner");
    const input = parse(joinLinkInput, await c.req.json().catch(() => ({})));
    const set: Partial<typeof trees.$inferInsert> = {};
    if (input.role) set.joinRole = input.role;
    if (input.regenerate) set.joinToken = randomBytes(12).toString("base64url");
    if (Object.keys(set).length) await db.update(trees).set(set).where(eq(trees.id, treeId));
    if (input.regenerate) await audit(db, { treeId, user: c.var.user, action: "invite.create", meta: { role: input.role } });
    return c.json(await ensureJoinLink(treeId));
  })

  /** Entrar na família pelo link público. Quem já é membro entra direto. */
  .post("/join/:token", async (c) => {
    const [t] = await db.select().from(trees).where(eq(trees.joinToken, c.req.param("token")));
    if (!t) throw new HTTPException(404, { message: "Este link já não é válido. Peça um link novo à família." });
    const joined = await db
      .insert(treeMembers)
      .values({ treeId: t.id, userId: c.var.user.id, role: t.joinRole })
      .onConflictDoNothing()
      .returning({ userId: treeMembers.userId });
    if (joined.length) await audit(db, { treeId: t.id, user: c.var.user, action: "member.join", meta: { role: t.joinRole } });
    return c.json({ treeId: t.id });
  })

  .delete("/trees/:id/members/:userId", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "owner");
    if (c.req.param("userId") === c.var.user.id) badRequest("Não se pode remover a si próprio");
    const removed = await db
      .delete(treeMembers)
      .where(and(eq(treeMembers.treeId, treeId), eq(treeMembers.userId, c.req.param("userId"))))
      .returning({ userId: treeMembers.userId });
    if (removed.length) {
      const [u] = await db.select({ name: user.name }).from(user).where(eq(user.id, removed[0].userId));
      await audit(db, { treeId, user: c.var.user, action: "member.remove", meta: { memberName: u?.name ?? "?" } });
    }
    return c.json({ ok: true });
  })

  .post("/trees/:id/invites", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "owner");
    const { role } = parse(inviteInput, await c.req.json().catch(() => ({})));
    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 14 * 24 * 3600 * 1000);
    await db.insert(invites).values({ token, treeId, role, createdBy: c.var.user.id, expiresAt });
    await audit(db, { treeId, user: c.var.user, action: "invite.create", meta: { role } });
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
    const joined = await db
      .insert(treeMembers)
      .values({ treeId: inv.treeId, userId: c.var.user.id, role: inv.role })
      .onConflictDoNothing()
      .returning({ userId: treeMembers.userId });
    if (joined.length) await audit(db, { treeId: inv.treeId, user: c.var.user, action: "member.join", meta: { role: inv.role } });
    return c.json({ treeId: inv.treeId });
  })

  // ---------- Livro da família (PDF) ----------
  .get("/trees/:id/book", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "viewer");
    return c.json(await bookStatus(treeId));
  })

  /** Gera já uma edição nova (normalmente é gerada no fim de cada dia com alterações). */
  .post("/trees/:id/book", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "owner");
    // demora (a IA escreve os textos novos): o estado diz quando estiver pronta
    void buildEdition(treeId, "manual", c.var.user.id).catch(() => {});
    return c.json(await bookStatus(treeId), 202);
  })

  .get("/trees/:id/book/:editionId", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "viewer");
    const f = await editionFile(treeId, c.req.param("editionId"));
    if (!f) throw new HTTPException(404, { message: "Edição não encontrada" });
    const ascii = f.name.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/"/g, "");
    return c.body(new Uint8Array(f.data), 200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Cache-Control": "private, max-age=31536000, immutable",
    });
  })

  // ---------- Histórico ----------
  /** Atividade recente da árvore, paginada por data (`before`). */
  .get("/trees/:id/activity", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "viewer");
    const before = c.req.query("before");
    const limit = Math.min(Number(c.req.query("limit") ?? 50) || 50, 200);
    const rows = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.treeId, treeId), before ? lt(auditLog.createdAt, new Date(before)) : undefined))
      .orderBy(desc(auditLog.createdAt))
      .limit(limit);
    return c.json(rows.map(toEntry) satisfies AuditEntry[]);
  })

  /** Contribuições: alterações às pessoas da árvore por membro, desde o início. */
  .get("/trees/:id/contributors", async (c) => {
    const treeId = c.req.param("id");
    await requireRole(c.var.user.id, treeId, "viewer");
    const count = (action: string) => sql<number>`(count(*) filter (where ${auditLog.action} like ${action}))::int`;
    // só pessoas que ainda estão na árvore: quem foi apagado depois já não conta
    const existing = sql`exists (select 1 from ${persons} where ${persons.id} = ${auditLog.personId})`;
    const added = sql<number>`(count(*) filter (where ${auditLog.action} = 'person.create' and ${existing}))::int`;
    const corrected = sql<number>`(count(distinct ${auditLog.personId}) filter (where ${auditLog.action} = 'person.update' and ${existing}))::int`;
    const photos = count("person.photo");
    const relations = count("relation.%");
    const facts = count("fact.add");
    const lastAt = sql<Date>`max(${auditLog.createdAt})`.mapWith(auditLog.createdAt);
    const rows = await db
      .select({
        userId: sql<string | null>`min(${auditLog.userId})`,
        // o nome mais recente (a pessoa pode ter mudado de nome)
        userName: sql<string>`(array_agg(${auditLog.userName} order by ${auditLog.createdAt} desc))[1]`,
        added,
        corrected,
        photos,
        relations,
        facts,
        lastAt,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.treeId, treeId),
          // mexer nas pessoas e ligações; convites, entradas e a pessoa de referência não contam
          sql`${auditLog.action} ~ '^(person\\.(create|update|delete|photo)|relation\\.|fact\\.|describe\\.apply)'`,
        ),
      )
      // contas apagadas ficam sem user_id: agrupa-as pelo nome
      .groupBy(sql`coalesce(${auditLog.userId}, ${auditLog.userName})`)
      // fora quem não deixou nada na árvore (ex.: criou alguém por engano e apagou)
      .having(sql`${added} + ${corrected} + ${photos} + ${relations} + ${facts} > 0`)
      .orderBy(desc(added), desc(corrected), desc(lastAt));
    return c.json(rows.map((r) => ({ ...r, lastAt: r.lastAt.toISOString() })) satisfies Contributor[]);
  })

  /** Tudo o que aconteceu a uma pessoa (incluindo ligações em que é a outra parte). */
  .get("/persons/:id/history", async (c) => {
    const p = await personTree(c.req.param("id"));
    await requireRole(c.var.user.id, p.treeId, "viewer");
    const rows = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.treeId, p.treeId), or(eq(auditLog.personId, p.id), eq(auditLog.relatedPersonId, p.id))))
      .orderBy(desc(auditLog.createdAt))
      .limit(200);
    return c.json(rows.map(toEntry) satisfies AuditEntry[]);
  });

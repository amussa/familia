/**
 * Livro da família em PDF: gera uma edição (Typst), guarda-a em UPLOAD_DIR/livros e, todos os dias
 * às 23h30 de Maputo, gera uma nova para cada árvore que teve alterações desde a última edição.
 * No máximo uma por dia: se o dono já preparou uma nesse dia, as alterações seguintes vão para a do dia seguinte.
 */
import type { BookStatus } from "@familia/shared";
import { and, asc, desc, eq, gt, isNotNull, lte, sql } from "drizzle-orm";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { db } from "../db";
import { auditLog, bookEditions, persons, trees } from "../db/schema";
import { env } from "../env";
import { loadFacts, loadGraph } from "../graph";
import { buildBookData } from "./model";
import { TEMPLATE } from "./template";
import { personTexts } from "./writer";

const run = promisify(execFile);
const TYPST = process.env.TYPST_BIN ?? "typst";
/** edições guardadas por árvore (as mais antigas são apagadas) */
const KEEP = 30;
/** 23h30 em Maputo (UTC+2, sem hora de verão) */
const DAILY_UTC = { hour: 21, minute: 30 };

/** Alterações que mudam o conteúdo do livro (entradas de membros, convites, etc. não contam). */
const changes = sql`${auditLog.action} ~ '^(person\\.(create|update|delete|photo)|relation\\.|fact\\.|tree\\.rename|describe\\.apply)'`;

const building = new Map<string, Promise<string | null>>();
const failures = new Map<string, string>();

async function lastEdition(treeId: string) {
  const [e] = await db.select().from(bookEditions).where(eq(bookEditions.treeId, treeId)).orderBy(desc(bookEditions.createdAt)).limit(1);
  return e;
}

/** Última alteração ao conteúdo depois da última edição (até `upTo`), ou null se não houver. */
async function changedSinceEdition(treeId: string, upTo?: Date) {
  const e = await lastEdition(treeId);
  const [r] = await db
    .select({ at: sql<Date | null>`max(${auditLog.createdAt})`.mapWith(auditLog.createdAt) })
    .from(auditLog)
    .where(and(eq(auditLog.treeId, treeId), changes, e ? gt(auditLog.createdAt, e.sourceAt) : undefined, upTo ? lte(auditLog.createdAt, upTo) : undefined));
  return r?.at ?? null;
}

export async function bookStatus(treeId: string): Promise<BookStatus> {
  const rows = await db.select().from(bookEditions).where(eq(bookEditions.treeId, treeId)).orderBy(desc(bookEditions.createdAt));
  return {
    editions: rows.map((e) => ({ id: e.id, createdAt: e.createdAt.toISOString(), pages: e.pages, persons: e.persons, bytes: e.bytes })),
    building: building.has(treeId),
    pendingChanges: !!(await changedSinceEdition(treeId)),
    error: failures.get(treeId) ?? null,
  };
}

export async function editionFile(treeId: string, editionId: string) {
  const [e] = await db
    .select({ file: bookEditions.file, createdAt: bookEditions.createdAt, treeName: trees.name })
    .from(bookEditions)
    .innerJoin(trees, eq(trees.id, bookEditions.treeId))
    .where(and(eq(bookEditions.id, editionId), eq(bookEditions.treeId, treeId)));
  if (!e) return null;
  const data = await readFile(path.join(env.UPLOAD_DIR, e.file)).catch(() => null);
  return data && { data, name: `${e.treeName} - Livro da família - ${maputoDay(e.createdAt)}.pdf` };
}

/** Gera uma edição nova (uma de cada vez por árvore). Devolve o id, ou null se a árvore estiver vazia. */
export function buildEdition(treeId: string, trigger: "daily" | "manual", userId: string | null = null) {
  const running = building.get(treeId);
  if (running) return running;
  failures.delete(treeId);
  const job = generate(treeId, trigger, userId)
    .catch((e) => {
      failures.set(treeId, "Não foi possível gerar o livro. Tente de novo mais tarde.");
      console.error("Livro: falhou a geração", e);
      throw e;
    })
    .finally(() => building.delete(treeId));
  building.set(treeId, job);
  return job;
}

async function generate(treeId: string, trigger: "daily" | "manual", userId: string | null) {
  const started = Date.now();
  // lida antes dos dados: o que mudar durante a geração entra na edição seguinte
  const sourceAt = (await changedSinceEdition(treeId)) ?? (await lastEdition(treeId))?.sourceAt ?? new Date();
  const [tree] = await db.select().from(trees).where(eq(trees.id, treeId));
  const [graph, facts] = await Promise.all([loadGraph(db, treeId), loadFacts(treeId)]);
  if (!graph.persons.length) return null;
  const texts = await personTexts(treeId, graph, facts);

  const dir = await mkdtemp(path.join(os.tmpdir(), "livro-"));
  try {
    // fotos em JPEG (o Typst não lê WebP)
    const photos = new Map<string, string>();
    const withPhoto = await db
      .select({ id: persons.id, file: persons.photoFile })
      .from(persons)
      .where(and(eq(persons.treeId, treeId), isNotNull(persons.photoFile)));
    if (withPhoto.length) await mkdir(path.join(dir, "fotos"));
    for (const p of withPhoto) {
      const out = `fotos/${p.id}.jpg`;
      const ok = await sharp(path.join(env.UPLOAD_DIR, p.file!))
        .jpeg({ quality: 85 })
        .toFile(path.join(dir, out))
        .then(() => true)
        .catch(() => false);
      if (ok) photos.set(p.id, out);
    }

    const data = buildBookData({ treeName: tree.name, graph, facts, rootPersonId: tree.rootPersonId, texts, photos, day: maputoDay(new Date()) });
    await writeFile(path.join(dir, "data.json"), JSON.stringify(data));
    await writeFile(path.join(dir, "livro.typ"), TEMPLATE);
    await run(TYPST, ["compile", "--root", dir, "--ignore-system-fonts", "livro.typ", "livro.pdf"], {
      cwd: dir,
      timeout: 10 * 60_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const pdf = await readFile(path.join(dir, "livro.pdf"));
    const pages = Number(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)/.exec(pdf.toString("latin1"))?.[1] ?? 0);

    const id = randomUUID();
    const file = path.join("livros", treeId, `${id}.pdf`);
    await mkdir(path.join(env.UPLOAD_DIR, "livros", treeId), { recursive: true });
    await writeFile(path.join(env.UPLOAD_DIR, file), pdf);
    await db.insert(bookEditions).values({ id, treeId, file, bytes: pdf.length, pages, persons: graph.persons.length, sourceAt, trigger, createdBy: userId });
    await prune(treeId);
    console.log(`Livro: edição ${id} (${pages} páginas, ${graph.persons.length} pessoas) em ${Math.round((Date.now() - started) / 1000)}s`);
    return id;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function prune(treeId: string) {
  const old = await db.select().from(bookEditions).where(eq(bookEditions.treeId, treeId)).orderBy(desc(bookEditions.createdAt)).offset(KEEP);
  for (const e of old) {
    await db.delete(bookEditions).where(eq(bookEditions.id, e.id));
    await unlink(path.join(env.UPLOAD_DIR, e.file)).catch(() => {});
  }
}

/** Dia em Maputo (AAAA-MM-DD). */
function maputoDay(d: Date) {
  return new Date(d.getTime() + 2 * 3600_000).toISOString().slice(0, 10);
}

/** O último "fim do dia" (23h30 de Maputo) que já passou. */
function lastDayEnd(now = new Date()) {
  const b = new Date(now);
  b.setUTCHours(DAILY_UTC.hour, DAILY_UTC.minute, 0, 0);
  if (b > now) b.setUTCDate(b.getUTCDate() - 1);
  return b;
}

/** Gera as edições das árvores com alterações até `upTo`, uma a uma (só uma edição por dia). */
async function dailyRun(upTo: Date) {
  const all = await db.select({ id: trees.id }).from(trees).orderBy(asc(trees.createdAt));
  for (const t of all) {
    const last = await lastEdition(t.id);
    if (last && maputoDay(last.createdAt) === maputoDay(upTo)) continue;
    if (!(await changedSinceEdition(t.id, upTo))) continue;
    await buildEdition(t.id, "daily").catch(() => {});
  }
}

/** Todos os dias às 23h30 de Maputo; ao arrancar, apanha o fim de dia que tenha passado com o servidor parado. */
export function startBookSchedule() {
  if (process.env.BOOK_DAILY === "off") return;
  setTimeout(() => void dailyRun(lastDayEnd()).catch((e) => console.error("Livro:", e)), 5 * 60_000);
  const next = () => {
    const at = lastDayEnd().getTime() + 24 * 3600_000;
    setTimeout(async () => {
      await dailyRun(new Date()).catch((e) => console.error("Livro:", e));
      next();
    }, at - Date.now() + 1000);
  };
  next();
}

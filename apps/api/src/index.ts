import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { auth } from "./auth";
import { startBookSchedule } from "./book";
import { env } from "./env";
import { runMigrations } from "./db/migrations";
import { publicApi } from "./public";
import { api } from "./routes";

const app = new Hono();
app.use(logger());

app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
app.get("/api/health", (c) => c.json({ ok: true }));
app.route("/api/public", publicApi);
app.route("/api", api);

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: "Erro interno" }, 500);
});

// Em produção a API serve também o frontend compilado (SPA)
const webDir = process.env.WEB_DIR;
if (webDir && existsSync(webDir)) {
  const indexHtml = await readFile(path.join(webDir, "index.html"), "utf8");
  app.use("/assets/*", serveStatic({ root: webDir, onFound: (_p, c) => c.header("Cache-Control", "public, max-age=31536000, immutable") }));
  // o service worker e o manifesto têm de chegar sempre atualizados (o Cloudflare guardaria 4 horas);
  // a página também: sem isto o Safari (sobretudo a app no ecrã principal do iPhone) guardava-a dias
  // e continuava a abrir a versão antiga depois de um deploy
  const fresh = (p: string) => p.endsWith("/sw.js") || p.endsWith(".webmanifest") || p.endsWith(".html");
  app.use(
    "*",
    serveStatic({
      root: webDir,
      onFound: (p, c) => {
        if (fresh(p)) c.header("Cache-Control", "no-cache");
      },
    }),
  );
  app.get("*", (c) => {
    if (c.req.path.startsWith("/api/")) return c.json({ error: "Não encontrado" }, 404);
    c.header("Cache-Control", "no-cache");
    return c.html(indexHtml);
  });
}

if (process.env.MIGRATE_ON_START === "true") {
  await runMigrations(process.env.MIGRATIONS_DIR ?? "./drizzle");
  console.log("Migrações aplicadas");
}

// livro da família: edição nova no fim de cada dia com alterações
startBookSchedule();

serve({ fetch: app.fetch, port: env.PORT }, (info) => console.log(`API a escutar em :${info.port}`));

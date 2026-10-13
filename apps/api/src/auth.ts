import { passwordProblems } from "@familia/shared";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { db } from "./db";
import * as schema from "./db/schema";
import { env } from "./env";

// rotas onde se define uma palavra-passe nova
const passwordPaths: Record<string, string> = {
  "/sign-up/email": "password",
  "/change-password": "newPassword",
  "/reset-password": "newPassword",
};

export const auth = betterAuth({
  baseURL: env.APP_URL,
  basePath: "/api/auth",
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.APP_URL],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
  }),
  // o mínimo do Better Auth fica em 8 para não bloquear o login de contas antigas;
  // palavras-passe novas passam pela regra mais exigente no hook abaixo
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  session: { expiresIn: 60 * 60 * 24 * 30 },
  // limita tentativas de login/registo por IP (atrás do nginx/Cloudflare)
  rateLimit: { enabled: true, window: 60, max: 30 },
  advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-real-ip", "x-forwarded-for"] } },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const field = passwordPaths[ctx.path];
      if (!field) return;
      const problems = passwordProblems(String(ctx.body?.[field] ?? ""), ctx.body?.email);
      if (problems.length) {
        throw new APIError("BAD_REQUEST", { message: `Palavra-passe fraca: ${problems.join("; ").toLowerCase()}`, code: "WEAK_PASSWORD" });
      }
    }),
  },
});

export type AuthUser = typeof auth.$Infer.Session.user;

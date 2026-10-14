import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "./db";
import * as schema from "./db/schema";
import { env } from "./env";

const YEAR = 60 * 60 * 24 * 365;

export const auth = betterAuth({
  baseURL: env.APP_URL,
  basePath: "/api/auth",
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.APP_URL],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
  }),
  // app pensada para pessoas sem experiência em tecnologia: qualquer senha serve
  emailAndPassword: { enabled: true, minPasswordLength: 1, maxPasswordLength: 128 },
  // quem entrou uma vez continua com sessão aberta (renovada a cada uso)
  session: { expiresIn: YEAR, updateAge: 60 * 60 * 24 },
  // limita tentativas de login/registo por IP (atrás do nginx/Cloudflare)
  rateLimit: { enabled: true, window: 60, max: 60 },
  advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-real-ip", "x-forwarded-for"] } },
});

export type AuthUser = typeof auth.$Infer.Session.user;

/** Define a senha de um utilizador (usado pelo link de nova senha). */
export async function setUserPassword(userId: string, password: string) {
  const ctx = await auth.$context;
  const hash = await ctx.password.hash(password);
  if (await ctx.internalAdapter.findCredentialAccount(userId)) await ctx.internalAdapter.updatePassword(userId, hash);
  else await ctx.internalAdapter.createAccount({ userId, providerId: "credential", accountId: userId, password: hash });
}

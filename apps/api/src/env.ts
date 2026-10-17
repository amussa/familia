function required(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente em falta: ${name}`);
  return v;
}

export const env = {
  DATABASE_URL: required("DATABASE_URL"),
  BETTER_AUTH_SECRET: required("BETTER_AUTH_SECRET"),
  // URL público da app, ex. https://familia.app.co.mz
  APP_URL: process.env.APP_URL ?? "http://localhost:5173",
  UPLOAD_DIR: process.env.UPLOAD_DIR ?? "./uploads",
  PORT: Number(process.env.PORT ?? 3000),
  // notificações de atividade (Web Push): sem chaves ficam desligadas
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY ?? "",
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY ?? "",
};

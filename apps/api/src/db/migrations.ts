import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db } from ".";

export async function runMigrations(folder = "./drizzle") {
  await migrate(db, { migrationsFolder: folder });
}

// npm run db:migrate
import { client } from "./db";
import { runMigrations } from "./db/migrations";

await runMigrations();
await client.end();
console.log("Migrações aplicadas");

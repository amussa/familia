import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  platform: "node",
  target: "node22",
  // o pacote partilhado é TypeScript puro, por isso entra no bundle
  noExternal: ["@familia/shared"],
});

import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgtap } from "@electric-sql/pglite-pgtap";

const databaseTestsDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(databaseTestsDirectory, "../../..");
const migrationDirectory = path.join(repositoryRoot, "supabase", "migrations");
const migrations = (await readdir(migrationDirectory))
  .filter((name) => name.endsWith(".sql"))
  .sort();

if (migrations.length === 0) {
  throw new Error("No database migrations found.");
}

const database = new PGlite({ extensions: { pgtap } });

try {
  await database.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema extensions;
  `);

  for (const migration of migrations) {
    const sql = await readFile(path.join(migrationDirectory, migration), "utf8");
    await database.exec(sql);
    console.log(`Applied ${migration}`);
  }

  for (const testFile of [
    "shared_match_operations.test.sql",
    "tournament_workspace.test.sql",
    "category_pools.test.sql",
    "pool_match_scheduling.test.sql",
    "category_advancement.test.sql",
  ]) {
    const test = await readFile(path.join(databaseTestsDirectory, testFile), "utf8");
    const results = await database.exec(test);
    const failures = results.flatMap((result) => result.rows)
      .flatMap((row) => Object.values(row))
      .filter((value) => typeof value === "string" && /^(not ok\b|# Looks like you failed)/m.test(value));
    if (failures.length) throw new Error(`${testFile} failed:\n${failures.join("\n")}`);
    console.log(`Passed ${testFile}`);
  }
} finally {
  await database.close();
}

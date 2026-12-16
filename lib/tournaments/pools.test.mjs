import { strict as assert } from "node:assert";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "../matches/validation" && context.parentURL?.endsWith("/tournaments/pool-validation.ts")) {
      return nextResolve(new URL("../matches/validation.ts", context.parentURL).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { generatePools } = await import("./pools.ts");
const { poolSaveInput } = await import("./pool-validation.ts");
const entrant = (n, club = "A") => ({ id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`, name: `Entrant ${n}`, club });
const entries = Array.from({ length: 10 }, (_, i) => entrant(i + 1, i < 6 ? "A" : "B"));

test("maximum is a ceiling and uneven pool sizes are balanced", () => {
  const pools = generatePools(entries, "maximum", 4);
  assert.deepEqual(pools.map((pool) => pool.length), [4, 3, 3]);
  assert.deepEqual(pools.flat().sort(), entries.map((entry) => entry.id).sort());
  assert.deepEqual(generatePools(entries, "count", 4).map((pool) => pool.length), [3, 3, 2, 2]);
});

test("club spreading is deterministic and best effort with balanced sizes", () => {
  const pools = generatePools(entries, "count", 3);
  const clubs = new Map(entries.map((entry) => [entry.id, entry.club]));
  assert.deepEqual(pools.map((pool) => pool.filter((id) => clubs.get(id) === "A").length), [2, 2, 2]);
  assert.deepEqual(generatePools([...entries].reverse(), "count", 3), pools);
});

test("rejects empty, singleton, duplicates and impossible settings", () => {
  for (const [roster, mode, value] of [[[], "count", 1], [[entrant(1)], "count", 1], [[entrant(1), entrant(1)], "count", 1], [entries, "count", 11], [entries, "maximum", 0], [entries, "unknown", 1]]) {
    assert.throws(() => generatePools(roster, mode, value));
  }
});

test("pool save requires explicit settings, exact shape, and no duplicates", () => {
  const id = entrant(50).id;
  const request = { operationId: id, expectedVersion: 0, rematches: false, mode: "maximum", value: 2, pools: [[entrant(1).id, entrant(2).id], [entrant(3).id]], finalized: false };
  assert.ok(poolSaveInput(id, id, request));
  assert.equal(poolSaveInput(id, id, { ...request, rematches: undefined }), null);
  assert.equal(poolSaveInput(id, id, { ...request, pools: [[entrant(1).id], [entrant(1).id]] }), null);
  assert.equal(poolSaveInput(id, id, { ...request, pools: [[entrant(1).id, entrant(2).id, entrant(3).id]] }), null);
  assert.equal(poolSaveInput(id, id, { ...request, expectedVersion: null }), null);
  assert.equal(poolSaveInput(id, id, { ...request, extra: true }), null);
  assert.equal(poolSaveInput("bad", id, request), null);
});

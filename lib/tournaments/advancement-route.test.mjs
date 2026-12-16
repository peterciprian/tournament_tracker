import { strict as assert } from "node:assert";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts")) {
      return nextResolve(new URL(`${specifier}.ts`, context.parentURL).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { GET } = await import("../../app/api/tournaments/[id]/categories/[categoryId]/advancement/route.ts");
const { POST: qualifiers } = await import("../../app/api/tournaments/[id]/categories/[categoryId]/advancement/qualifiers/route.ts");
const { POST: bracket } = await import("../../app/api/tournaments/[id]/categories/[categoryId]/advancement/bracket/route.ts");
const id = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
const context = { params: Promise.resolve({ id, categoryId: id }) };
const selection = { operationId: id, expectedVersion: 0, expectedPoolVersion: 1, expectedScheduleVersion: 1,
  expectedResultFingerprint: "a".repeat(32), selections: [{ participantId: id, poolIndex: 0 }] };
const draft = { operationId: other, expectedVersion: 0, expectedSelectionVersion: 1,
  slots: [{ participantId: id, bye: false }, { participantId: null, bye: true }], thirdPlace: true };
const request = (body) => new Request("http://localhost", { method: "POST",
  headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("validates bounded exact payloads, duplicate entrants, positions and byes", async () => {
  for (const body of [
    { ...selection, selections: [selection.selections[0], selection.selections[0]] },
    { ...selection, selections: [{ participantId: id, poolIndex: -1 }] },
    { ...selection, expectedResultFingerprint: "bad" }, { ...selection, extra: true },
    { ...selection, selections: Array(501).fill(selection.selections[0]) },
  ]) assert.equal((await qualifiers(request(body), context)).status, 400);
  for (const body of [
    { ...draft, slots: [{ participantId: id, bye: true }] },
    { ...draft, slots: [{ participantId: id, bye: false }, { participantId: id, bye: false }] },
    { ...draft, slots: Array(513).fill({ participantId: null, bye: false }) },
    { ...draft, expectedSelectionVersion: 0 },
  ]) assert.equal((await bracket(request(body), context)).status, 400);
});

test("forwards version snapshots and maps review differently for reads and writes", async () => {
  const originalFetch = globalThis.fetch, oldUrl = process.env.SUPABASE_URL, oldKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  process.env.SUPABASE_URL = "http://localhost:54321";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json({ status: "needs_review" });
  };
  try {
    const read = await GET(new Request("http://localhost"), context);
    assert.equal(read.status, 200);
    assert.equal(read.headers.get("cache-control"), "no-store");
    assert.equal((await qualifiers(request(selection), context)).status, 409);
    assert.equal((await bracket(request(draft), context)).status, 409);
    assert.match(calls[1].url, /save_category_qualifiers$/);
    assert.deepEqual(JSON.parse(calls[1].options.body), {
      p_tournament_id: id, p_category_id: id, p_operation_id: id, p_expected_version: 0,
      p_expected_pool_version: 1, p_expected_schedule_version: 1,
      p_expected_result_fingerprint: "a".repeat(32), p_selections: selection.selections,
    });
    assert.equal(JSON.parse(calls[2].options.body).p_third_place, true);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY; else process.env.SUPABASE_PUBLISHABLE_KEY = oldKey;
  }
});

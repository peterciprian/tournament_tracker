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

const { GET, POST } = await import("../../app/api/tournaments/[id]/categories/[categoryId]/pools/schedule/route.ts");
const id = "00000000-0000-0000-0000-000000000001";
const context = { params: Promise.resolve({ id, categoryId: id }) };
const payload = { operationId: id, expectedPoolVersion: 1, expectedScheduleVersion: 0, durationSeconds: 60 };
const request = (body) => new Request("http://localhost/api", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

test("validates exact scheduling inputs before accessing the database", async () => {
  for (const body of [
    { ...payload, durationSeconds: 0 }, { ...payload, durationSeconds: 1.5 },
    { ...payload, expectedPoolVersion: 0 }, { ...payload, expectedScheduleVersion: -1 },
    { ...payload, operationId: "bad" }, { ...payload, extra: true },
    { ...payload, durationSeconds: 2147483648 },
  ]) {
    assert.equal((await POST(request(body), context)).status, 400);
  }
  assert.equal((await GET(new Request("http://localhost"), { params: Promise.resolve({ id: "bad", categoryId: id }) })).status, 400);
});

test("uses public RPC arguments, disables caching, and exposes already scheduled conflict", async () => {
  const originalFetch = globalThis.fetch;
  const oldUrl = process.env.SUPABASE_URL;
  const oldKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  process.env.SUPABASE_URL = "http://localhost:54321";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  let calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json({ status: calls.length === 1 ? "ok" : "already_scheduled", schedule: null, history: [] });
  };
  try {
    const read = await GET(new Request("http://localhost"), context);
    assert.equal(read.status, 200);
    assert.equal(read.headers.get("cache-control"), "no-store");
    assert.match(calls[0].url, /\/read_category_pool_schedule$/);
    assert.deepEqual(JSON.parse(calls[0].options.body), { p_tournament_id: id, p_category_id: id });
    const write = await POST(request(payload), context);
    assert.equal(write.status, 409);
    assert.equal((await write.json()).status, "already_scheduled");
    assert.match(calls[1].url, /\/schedule_category_pool_matches$/);
    assert.deepEqual(JSON.parse(calls[1].options.body), {
      p_tournament_id: id, p_category_id: id, p_operation_id: id,
      p_expected_pool_version: 1, p_expected_schedule_version: 0, p_duration_seconds: 60,
    });
    assert.equal(calls[1].options.cache, "no-store");
  } finally {
    globalThis.fetch = originalFetch;
    if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY; else process.env.SUPABASE_PUBLISHABLE_KEY = oldKey;
  }
});

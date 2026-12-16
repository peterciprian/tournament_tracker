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
const complete = await import("../../app/api/scheduled-matches/[id]/complete/route.ts");
const correct = await import("../../app/api/scheduled-matches/[id]/correct/route.ts");
const scheduledContext = await import("../../app/api/matches/[id]/scheduled-context/route.ts");
const id = "2db540dc-301e-4e16-8938-c2742e036311";
const context = { params: Promise.resolve({ id }) };
const request = (body) => new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("result routes validate input and call the appropriate RPC", async () => {
  const originalFetch = globalThis.fetch;
  const oldUrl = process.env.SUPABASE_URL, oldKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  process.env.SUPABASE_URL = "http://localhost:54321";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json({ status: url.endsWith("/correct_scheduled_match_result") ? "conflict" : "ok", context: { matchId: id } });
  };
  try {
    const body = { operationId: id, expectedVersion: 4, result: { scoreA: 5, scoreB: 3, outcome: "A" } };
    assert.equal((await complete.POST(request({ ...body, result: { scoreA: -1, scoreB: 3, outcome: "A" } }), context)).status, 400);
    assert.equal((await complete.POST(request({ ...body, result: { scoreA: 5, scoreB: 3 } }), context)).status, 400);
    assert.equal((await complete.POST(request({ ...body, result: { ...body.result, outcome: ["A"] } }), context)).status, 400);
    assert.equal((await correct.POST(request({ ...body, reason: null, result: { ...body.result, outcome: ["A"] } }), context)).status, 400);
    assert.equal(calls.length, 0);
    const response = await complete.POST(request(body), context);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(calls[0].url, /\/complete_scheduled_match$/);
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      p_scheduled_match_id: id, p_operation_id: id, p_expected_match_version: 4, p_result: body.result,
    });
    const correction = await correct.POST(request({ ...body, reason: "Wrong score" }), context);
    assert.equal(correction.status, 409);
    assert.match(calls[1].url, /\/correct_scheduled_match_result$/);
    assert.deepEqual(JSON.parse(calls[1].options.body), {
      p_scheduled_match_id: id, p_operation_id: id, p_expected_result_version: 4,
      p_result: body.result, p_reason: "Wrong score",
    });
    const lookup = await scheduledContext.GET(new Request("http://localhost"), context);
    assert.equal(lookup.status, 200);
    assert.match(calls[2].url, /\/read_scheduled_pool_match$/);
    assert.deepEqual(JSON.parse(calls[2].options.body), { p_match_id: id });
  } finally {
    globalThis.fetch = originalFetch;
    if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY; else process.env.SUPABASE_PUBLISHABLE_KEY = oldKey;
  }
});

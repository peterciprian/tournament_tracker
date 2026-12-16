import { strict as assert } from "node:assert";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./validation" && context.parentURL?.endsWith("/matches/results.ts")) {
      return nextResolve(new URL("./validation.ts", context.parentURL).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { resultInput } = await import("./results.ts");

const id = "2db540dc-301e-4e16-8938-c2742e036311";
const body = { operationId: id, expectedVersion: 0, result: { scoreA: 5, scoreB: 3, outcome: "A" } };

test("completion maps exact score, explicit outcome, and match version to the RPC", () => {
  assert.deepEqual(resultInput(id, body, false), {
    p_scheduled_match_id: id, p_operation_id: id, p_expected_match_version: 0, p_result: body.result,
  });
  assert.equal(resultInput(id, { ...body, result: { scoreA: 5, scoreB: 3 } }, false), null);
  assert.equal(resultInput(id, { ...body, result: { ...body.result, outcome: "draw" } }, false), null);
  assert.equal(resultInput(id, { ...body, result: { ...body.result, outcome: ["A"] } }, false), null);
  assert.equal(resultInput(id, { ...body, result: { scoreA: -1, scoreB: 0, outcome: "A" } }, false), null);
  assert.equal(resultInput(id, { ...body, result: { scoreA: 3, scoreB: 3, outcome: "none" } }, false).p_result.outcome, "none");
  assert.equal(resultInput(id, { ...body, expectedVersion: 2147483648 }, false), null);
});

test("correction requires a version and accepts an optional bounded reason", () => {
  const correction = { ...body, expectedVersion: 1, reason: "Score recorded incorrectly" };
  assert.equal(resultInput(id, correction, true).p_expected_result_version, 1);
  assert.equal(resultInput(id, { ...correction, reason: null }, true).p_reason, null);
  assert.equal(resultInput(id, { ...correction, reason: "a".repeat(2001) }, true), null);
  assert.equal(resultInput(id, { ...correction, expectedVersion: 0 }, true), null);
});

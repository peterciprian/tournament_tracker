import { strict as assert } from "node:assert";
import { test } from "node:test";
import { commandInput, matchInput, tournamentInput } from "./validation.ts";

const id = "2db540dc-301e-4e16-8938-c2742e036311";

test("creation requires valid names, IDs and bounded integer duration", () => {
  assert.ok(tournamentInput({ operationId: id, name: "Open" }));
  assert.equal(tournamentInput({ operationId: id, name: " " }), null);
  assert.ok(matchInput({ operationId: id, tournamentId: id, name: "Match", durationSeconds: 180 }));
  assert.equal(matchInput({ operationId: id, tournamentId: id, name: "Match", durationSeconds: 2147483648 }), null);
  assert.equal(matchInput({ operationId: id, tournamentId: "bad", name: "Match", durationSeconds: 180 }), null);
});

test("creation rejects whitespace-only names but preserves surrounding whitespace", () => {
  const whitespace = [9, 10, 11, 12, 13, 32, 160, 5760, ...Array.from({ length: 11 }, (_, i) => 8192 + i),
    8232, 8233, 8239, 8287, 12288, 65279];
  for (const name of ["", "\r\n\t\v\f", "\u00a0\u1680\u2007\u202f\ufeff", ...whitespace.map((code) => String.fromCodePoint(code))]) {
    assert.equal(tournamentInput({ operationId: id, name }), null);
    assert.equal(matchInput({ operationId: id, tournamentId: id, name, durationSeconds: 1 }), null);
  }
  const name = " \tOpen\n";
  assert.equal(tournamentInput({ operationId: id, name }).p_name, name);
  assert.equal(matchInput({ operationId: id, tournamentId: id, name, durationSeconds: 1 }).p_name, name);
});

test("commands require exact supported payloads and version", () => {
  const base = { operationId: id, expectedVersion: 0 };
  assert.ok(commandInput(id, { ...base, type: "pause", payload: {} }));
  assert.ok(commandInput(id, { ...base, type: "score", payload: { fencer: "A", delta: -1 } }));
  assert.ok(commandInput(id, { ...base, type: "card", payload: { fencer: "B", color: "Red" } }));
  assert.equal(commandInput(id, { ...base, type: "score", payload: { fencer: ["A"], delta: 1 } }), null);
  assert.equal(commandInput(id, { ...base, type: "score", payload: { fencer: "A", delta: 2 } }), null);
  assert.equal(commandInput(id, { ...base, type: "pause", payload: { ignored: true } }), null);
  assert.equal(commandInput(id, { ...base, expectedVersion: -1, type: "start", payload: {} }), null);
});

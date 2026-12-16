import { strict as assert } from "node:assert";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "../matches/validation" && context.parentURL?.endsWith("/tournaments/validation.ts")) {
      return nextResolve(new URL("../matches/validation.ts", context.parentURL).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { isWorkspaceSnapshot, tournamentWorkspacePath, workspaceCommandInput } = await import("./validation.ts");

const id = "2db540dc-301e-4e16-8938-c2742e036311";
const secondId = "9a400b75-18f5-4cf5-b249-46dc355b1204";
const base = { operationId: id, expectedVersion: 0 };
const input = (type, payload, extra = {}) => workspaceCommandInput(id, { ...base, type, payload, ...extra });

function workspace() {
  return {
    id,
    name: "Event",
    version: 2,
    categories: [{ id: secondId, name: "Open" }, { id: "f2f7161d-776c-4c60-9966-62cc80dc6818", name: "Open" }],
    participants: [{ id: "a6a8e319-85a8-4f4a-a9ba-c409db598621", name: "Alex", club: "Club" }],
    registrations: [
      { categoryId: secondId, participantId: "a6a8e319-85a8-4f4a-a9ba-c409db598621" },
      { categoryId: "f2f7161d-776c-4c60-9966-62cc80dc6818", participantId: "a6a8e319-85a8-4f4a-a9ba-c409db598621" },
    ],
    matches: [{ id: "b5e3eb3c-d5e8-4d38-b217-0831fce23655", name: "Match 1" }],
  };
}

test("builds a direct workspace route from a UUID without requiring match details", () => {
  assert.equal(tournamentWorkspacePath(id), `/tournaments/${id}`);
  assert.equal(tournamentWorkspacePath("not-a-uuid"), null);
});

test("accepts a consistent workspace snapshot with duplicate names and multi-category registration", () => {
  assert.equal(isWorkspaceSnapshot(workspace(), id), true);
});

test("rejects workspace snapshots with malformed or cross-workspace data", () => {
  assert.equal(isWorkspaceSnapshot(workspace(), secondId), false);

  const malformedParticipant = workspace();
  malformedParticipant.participants[0].club = null;
  assert.equal(isWorkspaceSnapshot(malformedParticipant, id), false);

  const foreignRegistration = workspace();
  foreignRegistration.registrations[0].categoryId = "b5e3eb3c-d5e8-4d38-b217-0831fce23655";
  assert.equal(isWorkspaceSnapshot(foreignRegistration, id), false);

  const duplicateRegistration = workspace();
  duplicateRegistration.registrations[1] = { ...duplicateRegistration.registrations[0] };
  assert.equal(isWorkspaceSnapshot(duplicateRegistration, id), false);

  const malformedMatch = workspace();
  malformedMatch.matches[0].id = "not-a-uuid";
  assert.equal(isWorkspaceSnapshot(malformedMatch, id), false);

  const malformedVersion = workspace();
  malformedVersion.version = -1;
  assert.equal(isWorkspaceSnapshot(malformedVersion, id), false);
});

test("accepts supported workspace commands with exact payloads", () => {
  for (const [type, payload] of [
    ["create_category", { name: "Open" }],
    ["edit_category", { categoryId: id, name: "Open" }],
    ["create_participant", { name: "Alex", club: "Club" }],
    ["create_participant", { name: "Alex", club: "Club", categoryId: id }],
    ["edit_participant", { participantId: id, name: "Alex", club: "Club" }],
    ["register_participant", { categoryId: id, participantId: id }],
  ]) assert.ok(input(type, payload));
});

test("rejects malformed, unsupported and ambiguous inputs", () => {
  assert.equal(input("create_category", { name: "\u00a0\ufeff" }), null);
  assert.equal(input("create_category", { name: "X\0" }), null);
  assert.equal(input("create_category", { name: "X".repeat(201) }), null);
  assert.equal(input("create_category", { name: "Open", extra: true }), null);
  assert.equal(input("edit_category", { categoryId: "bad", name: "Open" }), null);
  assert.equal(input("create_participant", { name: "Alex", club: "Club", categoryId: null }), null);
  assert.equal(input("register_participant", { participantId: id }), null);
  assert.equal(input("delete_participant", { participantId: id }), null);
  assert.equal(input("create_category", { name: "Open" }, { expectedVersion: -1 }), null);
  assert.equal(input("create_category", { name: "Open" }, { expectedVersion: 2147483648 }), null);
  assert.equal(input("create_category", { name: "Open" }, { operationId: "bad" }), null);
  assert.equal(workspaceCommandInput("bad", { ...base, type: "create_category", payload: { name: "Open" } }), null);
});

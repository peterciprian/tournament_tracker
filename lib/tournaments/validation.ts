import { isObject, isUuid } from "../matches/validation";

export type WorkspaceSnapshot = {
  id: string;
  name: string;
  version: number;
  categories: { id: string; name: string }[];
  participants: { id: string; name: string; club: string }[];
  registrations: { categoryId: string; participantId: string }[];
  matches: { id: string; name: string }[];
};

function keys(value: Record<string, unknown>, expected: string[]) {
  return Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key));
}

function name(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0") && value.trim().length > 0 && [...value].length <= 200;
}

export function tournamentWorkspacePath(tournamentId: unknown) {
  return isUuid(tournamentId) ? `/tournaments/${encodeURIComponent(tournamentId)}` : null;
}

export function isWorkspaceSnapshot(value: unknown, expectedId: string): value is WorkspaceSnapshot {
  if (!isObject(value) || !isUuid(expectedId) || value.id !== expectedId ||
      typeof value.name !== "string" || !name(value.name) ||
      typeof value.version !== "number" || !Number.isInteger(value.version) ||
      value.version < 0 || value.version > 2147483647 ||
      !Array.isArray(value.categories) || !Array.isArray(value.participants) ||
      !Array.isArray(value.registrations) || !Array.isArray(value.matches)) return false;

  const categoryIds = new Set<string>();
  for (const category of value.categories) {
    if (!isObject(category) || !isUuid(category.id) || categoryIds.has(category.id) || !name(category.name)) return false;
    categoryIds.add(category.id);
  }

  const participantIds = new Set<string>();
  for (const participant of value.participants) {
    if (!isObject(participant) || !isUuid(participant.id) || participantIds.has(participant.id) ||
        !name(participant.name) || !name(participant.club)) return false;
    participantIds.add(participant.id);
  }

  const registrations = new Set<string>();
  for (const registration of value.registrations) {
    if (!isObject(registration) || !isUuid(registration.categoryId) || !categoryIds.has(registration.categoryId) ||
        !isUuid(registration.participantId) || !participantIds.has(registration.participantId)) return false;
    const key = `${registration.categoryId}:${registration.participantId}`;
    if (registrations.has(key)) return false;
    registrations.add(key);
  }

  const matchIds = new Set<string>();
  for (const match of value.matches) {
    if (!isObject(match) || !isUuid(match.id) || matchIds.has(match.id) || !name(match.name)) return false;
    matchIds.add(match.id);
  }

  return true;
}

export function workspaceCommandInput(tournamentId: unknown, value: unknown) {
  if (!isUuid(tournamentId) || !isObject(value) ||
      !keys(value, ["operationId", "expectedVersion", "type", "payload"]) ||
      !isUuid(value.operationId) || !Number.isInteger(value.expectedVersion) ||
      (value.expectedVersion as number) < 0 || (value.expectedVersion as number) > 2147483647 ||
      typeof value.type !== "string" || !isObject(value.payload)) return null;
  const p = value.payload;
  switch (value.type) {
    case "create_category":
      if (!keys(p, ["name"]) || !name(p.name)) return null;
      break;
    case "edit_category":
      if (!keys(p, ["categoryId", "name"]) || !isUuid(p.categoryId) || !name(p.name)) return null;
      break;
    case "create_participant":
      if (!(keys(p, ["name", "club"]) || (keys(p, ["name", "club", "categoryId"]) && isUuid(p.categoryId))) ||
          !name(p.name) || !name(p.club)) return null;
      break;
    case "edit_participant":
      if (!keys(p, ["participantId", "name", "club"]) || !isUuid(p.participantId) || !name(p.name) || !name(p.club)) return null;
      break;
    case "register_participant":
      if (!keys(p, ["categoryId", "participantId"]) || !isUuid(p.categoryId) || !isUuid(p.participantId)) return null;
      break;
    default:
      return null;
  }
  return { p_tournament_id: tournamentId, p_operation_id: value.operationId, p_expected_version: value.expectedVersion, p_type: value.type, p_payload: p };
}

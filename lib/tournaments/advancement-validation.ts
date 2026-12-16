import { isObject, isUuid } from "../matches/validation";

const integer = (value: unknown, min: number) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= 2147483647;
const exact = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

export function qualifierInput(tournamentId: unknown, categoryId: unknown, body: unknown) {
  if (!isUuid(tournamentId) || !isUuid(categoryId) || !isObject(body) ||
      !exact(body, ["operationId", "expectedVersion", "expectedPoolVersion", "expectedScheduleVersion", "expectedResultFingerprint", "selections"]) ||
      !isUuid(body.operationId) || !integer(body.expectedVersion, 0) ||
      !integer(body.expectedPoolVersion, 1) || !integer(body.expectedScheduleVersion, 1) ||
      typeof body.expectedResultFingerprint !== "string" || !/^[0-9a-f]{32}$/.test(body.expectedResultFingerprint) ||
      !Array.isArray(body.selections) || body.selections.length > 500 ||
      !body.selections.every((item) => isObject(item) && exact(item, ["participantId", "poolIndex"]) &&
        isUuid(item.participantId) && integer(item.poolIndex, 0) && (item.poolIndex as number) <= 999999999)) return null;
  const ids = body.selections.map((item) => item.participantId.toLowerCase());
  if (new Set(ids).size !== ids.length) return null;
  return {
    p_tournament_id: tournamentId, p_category_id: categoryId, p_operation_id: body.operationId,
    p_expected_version: body.expectedVersion, p_expected_pool_version: body.expectedPoolVersion,
    p_expected_schedule_version: body.expectedScheduleVersion, p_expected_result_fingerprint: body.expectedResultFingerprint,
    p_selections: body.selections,
  };
}

export function bracketInput(tournamentId: unknown, categoryId: unknown, body: unknown) {
  if (!isUuid(tournamentId) || !isUuid(categoryId) || !isObject(body) ||
      !exact(body, ["operationId", "expectedVersion", "expectedSelectionVersion", "slots", "thirdPlace"]) ||
      !isUuid(body.operationId) || !integer(body.expectedVersion, 0) ||
      !integer(body.expectedSelectionVersion, 1) || typeof body.thirdPlace !== "boolean" ||
      !Array.isArray(body.slots) || body.slots.length > 512 ||
      !body.slots.every((slot) => isObject(slot) && exact(slot, ["participantId", "bye"]) &&
        typeof slot.bye === "boolean" && (slot.participantId === null || (isUuid(slot.participantId) && !slot.bye)))) return null;
  const ids = body.slots.flatMap((slot) => typeof slot.participantId === "string" ? [slot.participantId.toLowerCase()] : []);
  if (new Set(ids).size !== ids.length) return null;
  return {
    p_tournament_id: tournamentId, p_category_id: categoryId, p_operation_id: body.operationId,
    p_expected_version: body.expectedVersion, p_expected_selection_version: body.expectedSelectionVersion,
    p_slots: body.slots, p_third_place: body.thirdPlace,
  };
}

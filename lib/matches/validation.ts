type ObjectValue = Record<string, unknown>;

export function isObject(value: unknown): value is ObjectValue {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function keys(value: ObjectValue, expected: string[]) {
  return Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key));
}

function name(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0") && value.trim().length > 0 && [...value].length <= 200;
}

export function tournamentInput(value: unknown) {
  if (!isObject(value) || !keys(value, ["operationId", "name"]) || !isUuid(value.operationId) || !name(value.name)) return null;
  return { p_operation_id: value.operationId, p_name: value.name };
}

export function matchInput(value: unknown) {
  if (!isObject(value) || !keys(value, ["operationId", "tournamentId", "name", "durationSeconds"]) ||
      !isUuid(value.operationId) || !isUuid(value.tournamentId) || !name(value.name) ||
      !Number.isInteger(value.durationSeconds) || (value.durationSeconds as number) < 1 ||
      (value.durationSeconds as number) > 2147483647) return null;
  return { p_operation_id: value.operationId, p_tournament_id: value.tournamentId, p_name: value.name, p_duration_seconds: value.durationSeconds };
}

export function commandInput(matchId: unknown, value: unknown) {
  if (!isUuid(matchId) || !isObject(value) || !keys(value, ["operationId", "expectedVersion", "type", "payload"]) ||
      !isUuid(value.operationId) || !Number.isInteger(value.expectedVersion) ||
      (value.expectedVersion as number) < 0 || (value.expectedVersion as number) > 2147483647 ||
      typeof value.type !== "string" || !isObject(value.payload)) return null;
  const payload = value.payload;
  if (["start", "pause", "reset"].includes(value.type)) {
    if (!keys(payload, [])) return null;
  } else if (value.type === "score") {
    if (!keys(payload, ["fencer", "delta"]) || (payload.fencer !== "A" && payload.fencer !== "B") ||
        (payload.delta !== 1 && payload.delta !== -1)) return null;
  } else if (value.type === "card") {
    if (!keys(payload, ["fencer", "color"]) || (payload.fencer !== "A" && payload.fencer !== "B") ||
        (payload.color !== "Yellow" && payload.color !== "Red" && payload.color !== "Black")) return null;
  } else return null;
  return { p_match_id: matchId, p_operation_id: value.operationId, p_expected_version: value.expectedVersion, p_type: value.type, p_payload: payload };
}

import { isObject, isUuid } from "./validation";

const max = 2147483647;
const integer = (value: unknown, min: number) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

export function resultInput(id: unknown, body: unknown, correction: boolean) {
  if (!isUuid(id) || !isObject(body)) return null;
  const keys = correction
    ? ["operationId", "expectedVersion", "result", "reason"]
    : ["operationId", "expectedVersion", "result"];
  if (Object.keys(body).length !== keys.length || !keys.every((key) => Object.hasOwn(body, key)) ||
      !isUuid(body.operationId) || !integer(body.expectedVersion, correction ? 1 : 0) ||
      !isObject(body.result) || Object.keys(body.result).length !== 3 ||
      !integer(body.result.scoreA, 0) || !integer(body.result.scoreB, 0) ||
      typeof body.result.outcome !== "string" ||
      !["A", "B", "none"].includes(body.result.outcome)) return null;
  if (correction && body.reason !== null && (typeof body.reason !== "string" || body.reason.includes("\0") ||
      [...body.reason].length > 2000)) return null;
  const common = { p_scheduled_match_id: id, p_operation_id: body.operationId, p_result: body.result };
  return correction
    ? { ...common, p_expected_result_version: body.expectedVersion, p_reason: body.reason }
    : { ...common, p_expected_match_version: body.expectedVersion };
}

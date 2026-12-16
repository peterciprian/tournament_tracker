import { isObject, isUuid } from "../matches/validation";

export function poolSaveInput(tournamentId: unknown, categoryId: unknown, body: unknown) {
  if (!isUuid(tournamentId) || !isUuid(categoryId) || !isObject(body)) return null;
  const keys = ["operationId", "expectedVersion", "rematches", "mode", "value", "pools", "finalized"];
  if (Object.keys(body).length !== keys.length || !keys.every((key) => Object.hasOwn(body, key)) ||
      !isUuid(body.operationId) || !Number.isInteger(body.expectedVersion) ||
      (body.expectedVersion as number) < 0 || (body.expectedVersion as number) > 2147483647 ||
      typeof body.rematches !== "boolean" || typeof body.finalized !== "boolean" ||
      (body.mode !== "maximum" && body.mode !== "count") ||
      !Number.isInteger(body.value) || (body.value as number) < 1 || (body.value as number) > 2147483647 ||
      !Array.isArray(body.pools) || body.pools.length === 0 ||
      !body.pools.every((pool) => Array.isArray(pool) && pool.length > 0 && pool.every(isUuid))) return null;
  const ids = body.pools.flat().map((id: string) => id.toLowerCase());
  if (new Set(ids).size !== ids.length ||
      (body.mode === "count" && body.pools.length !== body.value) ||
      (body.mode === "maximum" && (body.pools.some((pool: string[]) => pool.length > (body.value as number)) ||
        body.pools.length !== Math.ceil(ids.length / (body.value as number))))) return null;
  return {
    p_tournament_id: tournamentId, p_category_id: categoryId, p_operation_id: body.operationId,
    p_expected_version: body.expectedVersion, p_rematches: body.rematches, p_mode: body.mode,
    p_value: body.value, p_pools: body.pools, p_finalized: body.finalized,
  };
}

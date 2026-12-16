import { readBody, reply } from "../../../../../../../../lib/matches/server";
import { isObject, isUuid } from "../../../../../../../../lib/matches/validation";

type Context = { params: Promise<{ id: string; categoryId: string }> };

function configuration() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password || parsed.search || parsed.hash ||
        (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)))) return null;
    if (!key.startsWith("sb_publishable_")) {
      const parts = key.split(".");
      if (parts.length !== 3 || JSON.parse(Buffer.from(parts[1], "base64url").toString()).role !== "anon") return null;
    }
    return { url: url.replace(/\/+$/, ""), key };
  } catch {
    return null;
  }
}

async function scheduleRpc(name: string, args: object) {
  const config = configuration();
  if (!config) {
    console.error(JSON.stringify({ event: "pool_schedule_rpc_unavailable", reason: "missing_or_invalid_configuration" }));
    return reply("unavailable", 503);
  }
  try {
    const response = await fetch(`${config.url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: config.key, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new Error(`upstream_http_${response.status}`);
    const data: unknown = await response.json();
    if (!isObject(data) || typeof data.status !== "string") throw new Error("invalid_upstream_response");
    const codes: Record<string, number> = { ok: 200, invalid: 400, not_found: 404, conflict: 409, idempotency_conflict: 409, already_scheduled: 409 };
    const status = codes[data.status];
    if (!status) throw new Error("invalid_upstream_status");
    return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error(JSON.stringify({ event: "pool_schedule_rpc_unavailable", rpc: name, reason: "upstream_failure" }));
    return reply("unavailable", 503);
  }
}

export async function GET(_request: Request, { params }: Context) {
  const { id, categoryId } = await params;
  if (!isUuid(id) || !isUuid(categoryId)) return reply("invalid", 400);
  return scheduleRpc("read_category_pool_schedule", { p_tournament_id: id, p_category_id: categoryId });
}

export async function POST(request: Request, { params }: Context) {
  const { id, categoryId } = await params;
  const body = await readBody(request);
  const keys = ["operationId", "expectedPoolVersion", "expectedScheduleVersion", "durationSeconds"];
  const validInteger = (value: unknown, min: number) => Number.isInteger(value) && (value as number) >= min && (value as number) <= 2147483647;
  if (!isUuid(id) || !isUuid(categoryId) || !isObject(body) ||
      Object.keys(body).length !== keys.length || !keys.every((key) => Object.hasOwn(body, key)) ||
      !isUuid(body.operationId) || !validInteger(body.expectedPoolVersion, 1) ||
      !validInteger(body.expectedScheduleVersion, 0) || !validInteger(body.durationSeconds, 1)) return reply("invalid", 400);
  return scheduleRpc("schedule_category_pool_matches", {
    p_tournament_id: id, p_category_id: categoryId, p_operation_id: body.operationId,
    p_expected_pool_version: body.expectedPoolVersion, p_expected_schedule_version: body.expectedScheduleVersion,
    p_duration_seconds: body.durationSeconds,
  });
}

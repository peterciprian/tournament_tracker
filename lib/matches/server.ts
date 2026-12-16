import { isObject } from "./validation";

const headers = { "Cache-Control": "no-store" };

export function reply(status: string, code: number) {
  return Response.json({ status }, { status: code, headers });
}

export async function readBody(request: Request, limit = 4096): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const text = new TextDecoder().decode(Buffer.concat(chunks));
    return JSON.parse(text);
  } catch {
    return null;
  }
}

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

export async function callRpc(name: string, args: object, needsReviewCode = 409): Promise<Response> {
  const config = configuration();
  if (!config) {
    console.error(JSON.stringify({ event: "match_rpc_unavailable", reason: "missing_or_invalid_configuration" }));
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
    const codes: Record<string, number> = { ok: 200, invalid: 400, not_found: 404, conflict: 409, idempotency_conflict: 409, needs_review: needsReviewCode };
    const code = codes[data.status];
    if (!code) throw new Error("invalid_upstream_status");
    return Response.json(data, { status: code, headers });
  } catch {
    console.error(JSON.stringify({ event: "match_rpc_unavailable", rpc: name, reason: "upstream_failure" }));
    return reply("unavailable", 503);
  }
}

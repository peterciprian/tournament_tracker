export async function requestJson(url: string, init?: RequestInit): Promise<{ ok: boolean; statusCode: number; data: Record<string, unknown> }> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { ...init, cache: "no-store", signal: controller.signal });
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid server response");
    return { ok: response.ok, statusCode: response.status, data: data as Record<string, unknown> };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function postJson(body: object): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

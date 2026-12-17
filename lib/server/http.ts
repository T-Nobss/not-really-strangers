import 'server-only';

const STATUS: Record<string, number> = {
  not_found: 404,
  expired: 410,
  room_full: 409,
  stale_version: 409,
  busy: 503,
  rate_limited: 429,
  not_in_room: 403,
  not_host: 403,
  not_your_turn: 403,
  not_answerer: 403,
  bad_request: 400,
  invalid_name: 400,
  unauthorized: 401,
  server_error: 500,
};

export function json(body: { ok: boolean; error?: string; [k: string]: unknown }): Response {
  const status = body.ok ? 200 : STATUS[body.error ?? ''] ?? 422;
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const text = await req.text();
    if (text.length > 4096) return {};
    const v = text ? JSON.parse(text) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export async function guard(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: 'server_error' });
  }
}

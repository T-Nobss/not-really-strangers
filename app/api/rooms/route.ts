import { createRoom } from '@/lib/server/service';
import { guard, json, readBody } from '@/lib/server/http';
import { clientIp, rateLimit } from '@/lib/server/ratelimit';

export const dynamic = 'force-dynamic';

/** POST /api/rooms  { name, length } -> { code, token, seat: 0 } */
export async function POST(req: Request) {
  return guard(async () => {
    if (!rateLimit(`create:${clientIp(req)}`, 20, 10 * 60 * 1000)) return json({ ok: false, error: 'rate_limited' });
    const body = await readBody(req);
    return json(await createRoom({ name: body.name, length: body.length, rounds: body.rounds, custom: body.custom }));
  });
}

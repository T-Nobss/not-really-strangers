import { act, heartbeat, isAction, joinRoom, rematch } from '@/lib/server/service';
import { guard, json, readBody } from '@/lib/server/http';
import { clientIp, rateLimit } from '@/lib/server/ratelimit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/rooms/:code/{join|heartbeat|rematch|start|startRound|flip|done|next|pass|keep|nextRound}
 * Body: { token, version?, idx?, round?, name? }
 */
export async function POST(req: Request, ctx: { params: Promise<{ code: string; action: string }> }) {
  return guard(async () => {
    const { code, action } = await ctx.params;
    const body = await readBody(req);
    switch (action) {
      case 'join':
        if (!rateLimit(`join:${clientIp(req)}`, 60, 10 * 60 * 1000)) return json({ ok: false, error: 'rate_limited' });
        return json(await joinRoom(code, { name: body.name, token: body.token }));
      case 'heartbeat':
        return json(await heartbeat(code, body.token));
      case 'rematch':
        return json(await rematch(code, body.token));
      default:
        if (!isAction(action)) return json({ ok: false, error: 'not_found' });
        return json(await act(code, body, action));
    }
  });
}

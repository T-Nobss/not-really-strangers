import { getRoom } from '@/lib/server/service';
import { guard, json } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

/** GET /api/rooms/:code  (header x-player-token optional) -> { state, seat } */
export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  return guard(async () => {
    const { code } = await ctx.params;
    return json(await getRoom(code, req.headers.get('x-player-token') ?? undefined));
  });
}

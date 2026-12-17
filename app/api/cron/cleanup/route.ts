import { cleanupExpired } from '@/lib/server/service';
import { guard, json } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

/** Deletes rooms idle for 24h+. Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  return guard(async () => {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
      return json({ ok: false, error: 'unauthorized' });
    }
    return json({ ok: true, deleted: await cleanupExpired() });
  });
}

import { publishableKey, serviceKey, supabaseUrl } from '@/lib/server/env';
import { getStore } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

/**
 * GET /api/health: which settings the server can see (yes/no only, never values)
 * and whether it can reach the database. Safe to open in a browser.
 */
export async function GET() {
  const env = {
    supabaseUrl: !!supabaseUrl(),
    secretKey: !!serviceKey(),
    publishableKey: !!publishableKey(),
    cronSecret: !!process.env.CRON_SECRET,
  };
  let store = 'unknown';
  let database = 'not checked';
  try {
    const s = getStore();
    store = s.kind;
    await s.get('ZZZZZZ'); // a code that can't exist: a read that changes nothing
    database = 'ok';
  } catch (e) {
    database = (e as Error).message.slice(0, 200);
  }
  const ok = store === 'supabase' && database === 'ok';
  return Response.json({ ok, store, database, env }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}

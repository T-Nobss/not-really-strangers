import { publishableKey, supabaseUrl } from '@/lib/server/env';

export const dynamic = 'force-dynamic';

/** GET /api/config: public Realtime settings for the browser (URL + publishable key only). */
export async function GET() {
  const url = supabaseUrl();
  const key = publishableKey();
  return Response.json(url && key ? { realtime: { url, key } } : { realtime: null }, {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}

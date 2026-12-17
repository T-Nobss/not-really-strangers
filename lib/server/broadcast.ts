import 'server-only';
import type { PublicState } from '@/lib/game';

/** Realtime channel topic for a room. Clients subscribe with the same name. */
export const topicFor = (code: string) => `room:${code}`;

/**
 * Pushes the new public state to everyone subscribed to the room's Supabase
 * Realtime broadcast channel. Best effort: clients also poll as a fallback.
 */
export async function broadcastState(state: PublicState): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return; // memory mode: clients poll
  try {
    const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ topic: topicFor(state.code), event: 'state', payload: state, private: false }],
      }),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) console.warn('broadcast failed', res.status);
  } catch (e) {
    console.warn('broadcast error', (e as Error).message);
  }
}

import type { PublicState } from '@/lib/game';

export type ConnStatus = 'connecting' | 'live' | 'polling' | 'offline';

type Opts = {
  code: string;
  onState: (s: PublicState) => void;
  onStatus: (s: ConnStatus) => void;
  /** Fetches the latest state; resolves false when the network failed. */
  refetch: () => Promise<boolean>;
};

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
// Publishable key (sb_publishable_...) or legacy anon key; both are safe to expose.
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Keeps a room in sync.
 * - With Supabase configured: subscribes to the room's broadcast channel; while the
 *   socket is down, polls GET /api/rooms/:code every 3s.
 * - Without Supabase (local dev): polls every second.
 * Returns an unsubscribe function.
 */
export function subscribeRoom({ code, onState, onStatus, refetch }: Opts): () => void {
  let stopped = false;
  let socketLive = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cleanupSocket: (() => void) | undefined;

  const pollEvery = URL_ && ANON ? 3000 : 1000;

  const poll = async () => {
    if (stopped) return;
    if (!socketLive) {
      const ok = await refetch();
      if (stopped) return;
      onStatus(ok ? (URL_ && ANON ? 'polling' : 'live') : 'offline');
    }
    timer = setTimeout(poll, socketLive ? 15000 : pollEvery);
  };

  if (URL_ && ANON) {
    onStatus('connecting');
    // Loaded lazily so the realtime client never weighs on first load.
    import('@supabase/realtime-js')
      .then(({ RealtimeClient }) => {
        if (stopped) return;
        const client = new RealtimeClient(`${URL_}/realtime/v1`, { params: { apikey: ANON } });
        const channel = client.channel(`room:${code}`, { config: { broadcast: { self: false } } });
        channel.on('broadcast', { event: 'state' }, (msg) => onState(msg.payload as PublicState));
        channel.subscribe((status) => {
          if (stopped) return;
          const wasLive = socketLive;
          socketLive = status === 'SUBSCRIBED';
          onStatus(socketLive ? 'live' : 'polling');
          // Catch up on anything missed while the socket was down.
          if (socketLive && !wasLive) void refetch();
        });
        cleanupSocket = () => {
          void channel.unsubscribe();
          void client.disconnect();
        };
      })
      .catch(() => onStatus('polling'));
    timer = setTimeout(poll, pollEvery);
  } else {
    void poll();
  }

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    cleanupSocket?.();
  };
}

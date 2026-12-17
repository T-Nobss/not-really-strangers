import type { PublicState } from '@/lib/game';

export type ConnStatus = 'connecting' | 'live' | 'polling' | 'offline';

type Opts = {
  code: string;
  onState: (s: PublicState) => void;
  onStatus: (s: ConnStatus) => void;
  /** Fetches the latest state; resolves false when the network failed. */
  refetch: () => Promise<boolean>;
};

type RealtimeConfig = { url: string; key: string } | null;

// Build-time values if present; otherwise asked from the server (/api/config), so the
// browser never depends on exact variable names. The key is the publishable/anon key,
// which is safe to expose.
const BUILT_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const BUILT_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let configPromise: Promise<RealtimeConfig> | null = null;
function realtimeConfig(): Promise<RealtimeConfig> {
  if (BUILT_URL && BUILT_KEY) return Promise.resolve({ url: BUILT_URL, key: BUILT_KEY });
  configPromise ??= fetch('/api/config')
    .then((r) => r.json())
    .then((d) => (d?.realtime?.url && d?.realtime?.key ? (d.realtime as RealtimeConfig) : null))
    .catch(() => {
      configPromise = null; // retry next time
      return null;
    });
  return configPromise;
}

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
  let hasRealtime = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cleanupSocket: (() => void) | undefined;

  const poll = async () => {
    if (stopped) return;
    if (!socketLive) {
      const ok = await refetch();
      if (stopped) return;
      onStatus(ok ? (hasRealtime ? 'polling' : 'live') : 'offline');
    }
    timer = setTimeout(poll, socketLive ? 15000 : hasRealtime ? 3000 : 1000);
  };

  onStatus('connecting');
  void realtimeConfig().then((cfg) => {
    if (stopped) return;
    if (!cfg) {
      void poll(); // no Realtime (local dev): poll every second
      return;
    }
    hasRealtime = true;
    timer = setTimeout(poll, 3000);
    // Loaded lazily so the realtime client never weighs on first load.
    import('@supabase/realtime-js')
      .then(({ RealtimeClient }) => {
        if (stopped) return;
        const client = new RealtimeClient(`${cfg.url}/realtime/v1`, { params: { apikey: cfg.key } });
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
  });

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    cleanupSocket?.();
  };
}

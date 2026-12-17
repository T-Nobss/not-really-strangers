import type { PublicState, Seat } from '@/lib/game';

export type ApiOk<T = object> = { ok: true } & T;
export type ApiErr = { ok: false; error: string };

export async function api<T = object>(path: string, init: { method?: string; body?: object; token?: string } = {}): Promise<ApiOk<T> | ApiErr> {
  try {
    const res = await fetch(path, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.token ? { 'x-player-token': init.token } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
    const data = await res.json().catch(() => null);
    if (data && typeof data.ok === 'boolean') return data;
    return { ok: false, error: 'server_error' };
  } catch {
    return { ok: false, error: 'network' };
  }
}

export type RoomResponse = { state: PublicState; seat: Seat | null };

export const ERROR_TEXT: Record<string, string> = {
  network: 'Can’t reach the server. Check your connection.',
  server_error: 'Something went wrong on our side. Try again.',
  rate_limited: 'Too many rooms created. Wait a few minutes and try again.',
  invalid_name: 'Please enter a name.',
  not_found: 'This room doesn’t exist.',
  expired: 'This room has expired.',
  room_full: 'This room is full.',
  no_passes: 'No passes left this round.',
  busy: 'The room is busy. Try again.',
};

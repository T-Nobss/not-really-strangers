/**
 * Checks the exact HTTP requests sent to Supabase (PostgREST + Realtime broadcast),
 * using a fake fetch. Guards the production path that the in-memory store can't cover.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseStore } from '@/lib/server/store';
import { broadcastState } from '@/lib/server/broadcast';
import { newGameState, toPublic } from '@/lib/game';

type Call = { url: URL; method: string; body: unknown; headers: Headers };

function fakeFetch(respond: (c: Call) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const text = await req.text();
    const call = { url: new URL(req.url), method: req.method, body: text ? JSON.parse(text) : undefined, headers: req.headers };
    calls.push(call);
    const r = respond(call);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return { f, calls };
}

const URL_ = 'https://proj.supabase.co';
const state = newGameState('short', [{ name: 'Sam', tokenHash: 'h', lastSeen: '' }, null]);
const dbRow = { code: 'ABC234', state, version: 4, updated_at: '2026-01-01T00:00:00Z', seen0: null, seen1: '2026-01-01T00:00:00Z' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('SupabaseStore', () => {
  it('update is conditional on the expected version', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: { ...dbRow, version: 5 } }));
    const store = createSupabaseStore(URL_, 'service-key', f);
    const row = await store.update('ABC234', 4, state);
    const c = calls[0];
    expect(c.method).toBe('PATCH');
    expect(c.url.pathname).toBe('/rest/v1/rooms');
    expect(c.url.searchParams.get('code')).toBe('eq.ABC234');
    expect(c.url.searchParams.get('version')).toBe('eq.4');
    expect(c.body).toMatchObject({ version: 5, state });
    expect(c.headers.get('apikey')).toBe('service-key');
    expect(row).toMatchObject({ code: 'ABC234', version: 5, lastSeen: [null, '2026-01-01T00:00:00Z'] });
  });

  it('update returns null when no row matched (version conflict)', async () => {
    // PostgREST answers an update that matched zero rows with an empty array; maybeSingle() maps it to null.
    const { f } = fakeFetch(() => ({ status: 200, body: [] }));
    expect(await createSupabaseStore(URL_, 'k', f).update('ABC234', 4, state)).toBeNull();
  });

  it('create returns false on a duplicate code', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 409, body: { code: '23505', message: 'duplicate key' } }));
    expect(await createSupabaseStore(URL_, 'k', f).create('ABC234', state)).toBe(false);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body).toMatchObject({ code: 'ABC234', version: 1 });
  });

  it('touch updates only presence columns', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: dbRow }));
    await createSupabaseStore(URL_, 'k', f).touch('ABC234', 1);
    expect(Object.keys(calls[0].body as object).sort()).toEqual(['seen1', 'updated_at']);
  });

  it('cleanup deletes by updated_at', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: [{ code: 'A' }, { code: 'B' }] }));
    expect(await createSupabaseStore(URL_, 'k', f).deleteOlderThan(new Date('2026-01-01'))).toBe(2);
    expect(calls[0].method).toBe('DELETE');
    expect(calls[0].url.searchParams.get('updated_at')).toBe('lt.2026-01-01T00:00:00.000Z');
  });
});

describe('broadcast', () => {
  it('posts the public state to the room topic via the Realtime REST API', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 202 }));
    vi.stubGlobal('fetch', f);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', URL_);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
    const pub = toPublic('ABC234', 3, state);
    await broadcastState(pub);
    expect(calls[0].url.href).toBe(`${URL_}/realtime/v1/api/broadcast`);
    // A new-format secret key goes only in `apikey`, never as a Bearer token.
    expect(calls[0].headers.get('apikey')).toBe('service-key');
    expect(calls[0].headers.get('authorization')).toBeNull();
    expect(calls[0].body).toEqual({ messages: [{ topic: 'room:ABC234', event: 'state', payload: pub, private: false }] });
    expect(JSON.stringify(calls[0].body)).not.toContain('tokenHash');
  });

  it('also sends a legacy service_role JWT as a Bearer token, and reads SUPABASE_SECRET_KEY', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 202 }));
    vi.stubGlobal('fetch', f);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', URL_);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'eyJhbGciOi.legacy.jwt');
    await broadcastState(toPublic('ABC234', 3, state));
    expect(calls[0].headers.get('authorization')).toBe('Bearer eyJhbGciOi.legacy.jwt');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_xyz');
    await broadcastState(toPublic('ABC234', 3, state));
    expect(calls[1].headers.get('apikey')).toBe('sb_secret_xyz');
    expect(calls[1].headers.get('authorization')).toBeNull();
  });

  it('is a no-op without Supabase env', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 202 }));
    vi.stubGlobal('fetch', f);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_URL', '');
    await broadcastState(toPublic('ABC234', 3, state));
    expect(calls).toHaveLength(0);
  });
});

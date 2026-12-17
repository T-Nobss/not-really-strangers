import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { RoomState, Seat } from '@/lib/game';

export type RoomRow = {
  code: string;
  state: RoomState;
  version: number;
  updatedAt: string;
  lastSeen: [string | null, string | null];
};

/**
 * Persistence for rooms. Two implementations:
 * - Supabase (production): one `rooms` row per game, written with the service role key.
 * - Memory (local dev and tests, used when Supabase env vars are absent).
 */
export interface RoomStore {
  readonly kind: 'supabase' | 'memory';
  /** Inserts a new room. Returns false if the code already exists. */
  create(code: string, state: RoomState): Promise<boolean>;
  get(code: string): Promise<RoomRow | null>;
  /** Writes only if the stored version still equals `expectedVersion`. Returns null on conflict. */
  update(code: string, expectedVersion: number, state: RoomState): Promise<RoomRow | null>;
  /** Presence: records that `seat` is here, without touching state/version. */
  touch(code: string, seat: Seat): Promise<RoomRow | null>;
  /** Deletes rooms whose last activity is older than `before`. Returns how many. */
  deleteOlderThan(before: Date): Promise<number>;
}

/* ---------------- Memory ---------------- */

class MemoryStore implements RoomStore {
  readonly kind = 'memory' as const;
  private rows = new Map<string, RoomRow>();

  private clone(r: RoomRow): RoomRow {
    return structuredClone(r);
  }
  async create(code: string, state: RoomState) {
    if (this.rows.has(code)) return false;
    this.rows.set(code, { code, state: structuredClone(state), version: 1, updatedAt: new Date().toISOString(), lastSeen: [null, null] });
    return true;
  }
  async get(code: string) {
    const r = this.rows.get(code);
    return r ? this.clone(r) : null;
  }
  async update(code: string, expectedVersion: number, state: RoomState) {
    const r = this.rows.get(code);
    if (!r || r.version !== expectedVersion) return null;
    r.state = structuredClone(state);
    r.version += 1;
    r.updatedAt = new Date().toISOString();
    return this.clone(r);
  }
  async touch(code: string, seat: Seat) {
    const r = this.rows.get(code);
    if (!r) return null;
    const now = new Date().toISOString();
    r.lastSeen[seat] = now;
    r.updatedAt = now;
    return this.clone(r);
  }
  async deleteOlderThan(before: Date) {
    let n = 0;
    for (const [code, r] of this.rows) {
      if (new Date(r.updatedAt) < before) { this.rows.delete(code); n++; }
    }
    return n;
  }
  /** Test helper. */
  _setUpdatedAt(code: string, iso: string) {
    const r = this.rows.get(code);
    if (r) r.updatedAt = iso;
  }
}

/* ---------------- Supabase ---------------- */

type DbRow = {
  code: string;
  state: RoomState;
  version: number;
  updated_at: string;
  seen0: string | null;
  seen1: string | null;
};

const fromDb = (r: DbRow): RoomRow => ({
  code: r.code,
  state: r.state,
  version: r.version,
  updatedAt: r.updated_at,
  lastSeen: [r.seen0, r.seen1],
});

const COLS = 'code,state,version,updated_at,seen0,seen1';

export class SupabaseStore implements RoomStore {
  readonly kind = 'supabase' as const;
  constructor(private db: SupabaseClient) {}

  async create(code: string, state: RoomState) {
    const { error } = await this.db.from('rooms').insert({ code, state, version: 1 });
    if (!error) return true;
    if (error.code === '23505') return false; // unique violation: code taken
    throw new Error(`create failed: ${error.message}`);
  }
  async get(code: string) {
    const { data, error } = await this.db.from('rooms').select(COLS).eq('code', code).maybeSingle();
    if (error) throw new Error(`get failed: ${error.message}`);
    return data ? fromDb(data as DbRow) : null;
  }
  async update(code: string, expectedVersion: number, state: RoomState) {
    const { data, error } = await this.db
      .from('rooms')
      .update({ state, version: expectedVersion + 1, updated_at: new Date().toISOString() })
      .eq('code', code)
      .eq('version', expectedVersion)
      .select(COLS)
      .maybeSingle();
    if (error) throw new Error(`update failed: ${error.message}`);
    return data ? fromDb(data as DbRow) : null;
  }
  async touch(code: string, seat: Seat) {
    const now = new Date().toISOString();
    const { data, error } = await this.db
      .from('rooms')
      .update({ [seat === 0 ? 'seen0' : 'seen1']: now, updated_at: now })
      .eq('code', code)
      .select(COLS)
      .maybeSingle();
    if (error) throw new Error(`touch failed: ${error.message}`);
    return data ? fromDb(data as DbRow) : null;
  }
  async deleteOlderThan(before: Date) {
    const { data, error } = await this.db.from('rooms').delete().lt('updated_at', before.toISOString()).select('code');
    if (error) throw new Error(`cleanup failed: ${error.message}`);
    return data?.length ?? 0;
  }
}

export function createSupabaseStore(url: string, serviceKey: string, fetchImpl?: typeof fetch): SupabaseStore {
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: fetchImpl ? { fetch: fetchImpl } : undefined,
  });
  return new SupabaseStore(db);
}

/* ---------------- Factory ---------------- */

const g = globalThis as unknown as { __nrsStore?: RoomStore };

export function supabaseConfigured(): boolean {
  return !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getStore(): RoomStore {
  if (g.__nrsStore) return g.__nrsStore;
  if (supabaseConfigured()) {
    g.__nrsStore = createSupabaseStore(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  } else {
    if (process.env.VERCEL) {
      throw new Error('Supabase env vars are missing. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    }
    g.__nrsStore = new MemoryStore();
  }
  return g.__nrsStore;
}

/** Tests only: start from an empty in-memory store. */
export function resetMemoryStore(): MemoryStore {
  const s = new MemoryStore();
  g.__nrsStore = s;
  return s;
}

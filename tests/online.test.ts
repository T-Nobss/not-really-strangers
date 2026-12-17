/**
 * Integration tests: two simulated clients play through the real service layer
 * (and, in one test, the real Route Handlers) against the in-memory store.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PublicState, Seat } from '@/lib/game';
import { resetMemoryStore } from '@/lib/server/store';
import * as svc from '@/lib/server/service';
import type { ActionType } from '@/lib/game';

class Client {
  token = '';
  seat: Seat | null = null;
  state: PublicState | null = null;
  constructor(public name: string, public code = '') {}

  async create(length = 'short') {
    const r = await svc.createRoom({ name: this.name, length });
    if (!r.ok) throw new Error(r.error);
    Object.assign(this, { code: r.code, token: r.token, seat: r.seat, state: r.state });
    return this;
  }
  async join(code: string) {
    this.code = code;
    const r = await svc.joinRoom(code, { name: this.name, token: this.token || undefined });
    if (r.ok) Object.assign(this, { token: r.token, seat: r.seat, state: r.state });
    return r;
  }
  /** What a client does on (re)connect or when a realtime message arrives. */
  async sync() {
    const r = await svc.getRoom(this.code, this.token);
    if (!r.ok) throw new Error(r.error);
    this.state = r.state;
    this.seat = r.seat;
    return r.state;
  }
  async do(type: ActionType, extra: { idx?: number; round?: number; version?: number } = {}) {
    const s = this.state!;
    const r = await svc.act(this.code, { token: this.token, version: s.version, idx: s.idx, round: s.round, ...extra }, type);
    if (r.ok) this.state = r.state;
    return r;
  }
  async must(type: ActionType, extra = {}) {
    const r = await this.do(type, extra);
    if (!r.ok) throw new Error(`${this.name} ${type}: ${r.error}`);
    return r.state;
  }
}

async function both(a: Client, b: Client) {
  const [sa, sb] = [await a.sync(), await b.sync()];
  expect(sa).toEqual(sb);
  return sa;
}

async function setup(length = 'short') {
  const host = await new Client('Sam').create(length);
  const guest = new Client('Alex');
  const j = await guest.join(host.code);
  expect(j.ok).toBe(true);
  await host.sync(); // the host learns about the guest (realtime broadcast in the app)
  return { host, guest };
}

beforeEach(() => {
  resetMemoryStore();
});

describe('online play', () => {
  it('create -> join -> start -> full short game -> end, identical state on both clients', async () => {
    const { host, guest } = await setup();
    const bySeat = (s: Seat) => (host.seat === s ? host : guest);
    expect((await both(host, guest)).players.map((p) => p?.name)).toEqual(['Sam', 'Alex']);
    await host.must('start');
    let s = await both(host, guest);
    expect(s.phase).toBe('roundIntro');

    const keptExpected: string[] = [];
    let guard = 0;
    const rounds: number[] = [];
    while (s.phase !== 'ended' && guard++ < 300) {
      if (s.phase === 'roundIntro') {
        rounds.push(s.round);
        await guest.must('startRound');
      } else if (s.phase === 'roundEnd') {
        await guest.must('nextRound');
      } else {
        const asker = bySeat(s.turn);
        const ans = bySeat((1 - s.turn) as Seat);
        await asker.sync();
        await asker.must('flip');
        s = await both(host, guest);
        expect(s.cardState).toBe('revealed');
        if (s.idx === 0) {
          await ans.sync();
          await ans.must('keep');
          keptExpected.push(s.card!.t);
        }
        if (!s.card!.wc) {
          await ans.sync();
          await ans.must('done');
        }
        await asker.sync();
        const before = s.turn;
        const wc = s.card!.wc;
        await asker.must('next');
        s = await both(host, guest);
        if (s.phase === 'card') expect(s.turn).toBe(wc ? before : 1 - before);
        continue;
      }
      s = await both(host, guest);
    }
    expect(rounds).toEqual([0, 1, 2, 3]);
    expect(s.phase).toBe('ended');
    expect(s.kept).toEqual(keptExpected);
    expect(s.kept).toHaveLength(4);
  });

  it('rejects wrong-seat and wrong-phase actions', async () => {
    const { host, guest } = await setup();
    expect(await guest.do('start')).toEqual({ ok: false, error: 'not_host' });
    expect(await host.do('flip')).toEqual({ ok: false, error: 'wrong_phase' });
    await host.must('start');
    await host.must('startRound');
    await guest.sync();
    // Make sure the first card is a question: the deck's first card never is a wildcard.
    const s = await host.sync();
    expect(s.card!.wc).toBe(false);
    const asker = host.seat === s.turn ? host : guest;
    const ans = asker === host ? guest : host;
    expect(await ans.do('flip')).toEqual({ ok: false, error: 'not_your_turn' });
    await asker.must('flip');
    await ans.sync();
    expect(await asker.do('pass')).toEqual({ ok: false, error: 'not_answerer' });
    expect(await asker.do('done')).toEqual({ ok: false, error: 'not_answerer' });
    expect(await asker.do('next')).toEqual({ ok: false, error: 'answerer_not_done' });
    expect(await host.do('nextRound')).toEqual({ ok: false, error: 'wrong_phase' });
    const stranger = new Client('Eve', host.code);
    stranger.state = s;
    stranger.token = '00000000-0000-0000-0000-000000000000';
    expect(await stranger.do('keep')).toEqual({ ok: false, error: 'not_in_room' });
  });

  it('limits passes to 2 per player per round', async () => {
    const { host, guest } = await setup('long');
    await host.must('start');
    await host.must('startRound');
    const pick = async () => {
      const s = await host.sync();
      await guest.sync();
      return { s, asker: host.seat === s.turn ? host : guest, ans: host.seat === s.turn ? guest : host };
    };
    let { s, asker, ans } = await pick();
    const ansSeat = ans.seat!;
    let passes = 0;
    while (passes < 3) {
      ({ s, asker, ans } = await pick());
      if (s.card!.wc) { await asker.must('pass'); continue; }
      if (ans.seat !== ansSeat) throw new Error('turn changed during passes');
      await asker.must('flip');
      await ans.sync();
      const r = await ans.do('pass');
      if (passes < 2) {
        expect(r.ok).toBe(true);
        expect(ans.state!.passes[ansSeat]).toBe(1 - passes);
        expect(ans.state!.turn).toBe(asker.seat);
      } else {
        expect(r).toEqual({ ok: false, error: 'no_passes' });
      }
      passes++;
    }
  });

  it('double-tapping Next advances exactly one card', async () => {
    const { host, guest } = await setup();
    await host.must('start');
    await host.must('startRound');
    const s = await both(host, guest);
    const asker = host.seat === s.turn ? host : guest;
    const ans = asker === host ? guest : host;
    await asker.must('flip');
    await ans.sync();
    await ans.must('done');
    await asker.sync();
    const tapState = asker.state!;
    const body = { token: asker.token, version: tapState.version, idx: tapState.idx };
    const [r1, r2] = await Promise.all([svc.act(asker.code, body, 'next'), svc.act(asker.code, body, 'next')]);
    expect(r1.ok || r2.ok).toBe(true);
    const after = await both(host, guest);
    expect(after.idx).toBe(1);
    // A third, later duplicate (old idx) is a harmless no-op.
    const r3 = await svc.act(asker.code, { ...body, version: after.version }, 'next');
    expect(r3).toMatchObject({ ok: true, changed: false });
    expect((await both(host, guest)).idx).toBe(1);
  });

  it('rejects stale writes and the client recovers by refetching', async () => {
    const { host, guest } = await setup();
    await host.must('start');
    await host.must('startRound');
    const s = await both(host, guest);
    const asker = host.seat === s.turn ? host : guest;
    const other = asker === host ? guest : host;
    await asker.must('flip');
    // `other` still holds the old version.
    await asker.must('keep');
    expect(await other.do('keep', { version: s.version + 1 })).toEqual({ ok: false, error: 'stale_version' });
    await other.sync();
    expect((await other.do('keep')).ok).toBe(true);
  });

  it('reconnect: a client that missed changes renders the current state on return', async () => {
    const { host, guest } = await setup();
    await host.must('start');
    const stale = guest.state;
    await host.must('startRound');
    const s = await host.sync();
    const asker = host.seat === s.turn ? host : guest;
    if (asker === host) await host.must('flip');
    // Guest "drops": never synced since before startRound.
    expect(guest.state).toEqual(stale);
    const fresh = await guest.sync();
    expect(fresh).toEqual(await host.sync());
    expect(fresh.phase).toBe('card');
  });

  it('heartbeat records presence without bumping the version', async () => {
    const { host } = await setup();
    const before = await host.sync();
    await new Promise((r) => setTimeout(r, 5));
    const r = await svc.heartbeat(host.code, host.token);
    expect(r.ok && r.state.version).toBe(before.version);
    expect(r.ok && r.state.players[0].lastSeen > before.players[0].lastSeen).toBe(true);
    expect(await svc.heartbeat(host.code, 'nope-nope-nope')).toEqual({ ok: false, error: 'not_in_room' });
  });

  it('third joiner gets room_full; same-device rejoin restores the seat', async () => {
    const { host, guest } = await setup();
    const eve = new Client('Eve');
    expect(await eve.join(host.code)).toEqual({ ok: false, error: 'room_full' });
    const again = await svc.joinRoom(host.code, { name: 'whatever', token: guest.token });
    expect(again).toMatchObject({ ok: true, seat: 1, token: guest.token });
    expect((await svc.getRoom(host.code, host.token))).toMatchObject({ ok: true, seat: 0 });
    expect((await svc.getRoom(host.code, 'x'.repeat(36)))).toMatchObject({ ok: true, seat: null });
  });

  it('sanitizes names and rejects empty ones', async () => {
    expect(await svc.createRoom({ name: '   ' })).toEqual({ ok: false, error: 'invalid_name' });
    const r = await svc.createRoom({ name: '  Sam\u0000\u0007 the   magnificent and glorious ', length: 'long' });
    expect(r.ok && r.state.players[0].name).toBe('Sam the magnificent');
    expect(r.ok && r.state.length).toBe('long');
  });

  it('unknown and expired rooms', async () => {
    expect(await svc.getRoom('ZZZZZZ')).toEqual({ ok: false, error: 'not_found' });
    expect(await svc.getRoom('bad code!')).toEqual({ ok: false, error: 'not_found' });
    const store = resetMemoryStore();
    const host = await new Client('Sam').create();
    store._setUpdatedAt(host.code, new Date(Date.now() - 25 * 3600 * 1000).toISOString());
    expect(await svc.getRoom(host.code)).toEqual({ ok: false, error: 'expired' });
    expect(await svc.cleanupExpired()).toBe(1);
    expect(await svc.getRoom(host.code)).toEqual({ ok: false, error: 'not_found' });
  });

  it('keeps the chosen rounds through create, start and play again', async () => {
    const r = await svc.createRoom({ name: 'Sam', length: 'short', rounds: [1, 2] });
    expect(r.ok && r.state.rounds).toEqual([1, 2]);
    const bad = await svc.createRoom({ name: 'Sam', rounds: 'nonsense' });
    expect(bad.ok && bad.state.rounds).toEqual([0, 1, 2]);
    if (!r.ok) return;
    const guest = new Client('Alex');
    await guest.join(r.code);
    const host = new Client('Sam', r.code);
    host.token = r.token;
    await host.sync();
    await host.must('start');
    expect((await guest.sync()).round).toBe(1);
  });

  it('write-your-own: both players write over the API; neither sees the other\'s text early', async () => {
    const r = await svc.createRoom({ name: 'Sam', length: 'short', rounds: [0], custom: true });
    if (!r.ok) throw new Error(r.error);
    const host = new Client('Sam', r.code);
    host.token = r.token;
    const guest = new Client('Alex');
    await guest.join(r.code);
    await host.sync();
    await host.must('start');
    await host.must('startRound');
    // Play ordinary cards until the write card comes up.
    let s = await host.sync();
    for (let guard = 0; !s.card?.write && guard < 20; guard++) {
      const asker = host.seat === s.turn ? host : guest;
      const ans = asker === host ? guest : host;
      await asker.sync();
      await asker.must('flip');
      if (!asker.state!.card!.wc) { await ans.sync(); await ans.must('done'); await asker.sync(); }
      await asker.must('next');
      s = await host.sync();
    }
    expect(s.card?.write).toBe(true);
    await guest.sync();
    await guest.must('flip');
    await host.sync();
    const bad = await svc.act(r.code, { token: host.token, idx: s.idx, text: '' }, 'write');
    expect(bad).toEqual({ ok: false, error: 'empty_question' });
    const w1 = await svc.act(r.code, { token: host.token, idx: s.idx, text: 'Host secret question?' }, 'write');
    expect(w1.ok && w1.state.writing).toEqual(['done', 'pending']);
    const seen = await guest.sync();
    expect(JSON.stringify(seen)).not.toContain('Host secret question');
    const w2 = await svc.act(r.code, { token: guest.token, idx: s.idx, text: 'Guest question?' }, 'write');
    expect(w2.ok && w2.state.idx).toBe(s.idx + 1);
    const next = await host.sync();
    expect(next.card).toMatchObject({ t: '', wc: false });
    expect(next.card!.by).toBe(next.turn); // the current asker's question comes first
    expect(next).toEqual(await guest.sync());
  });

  it('room codes use the unambiguous alphabet', async () => {
    for (let i = 0; i < 30; i++) {
      const c = await new Client('A').create();
      expect(c.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    }
  });

  it('play again creates one linked room with the same players and seats', async () => {
    const { host, guest } = await setup();
    expect(await svc.rematch(host.code, host.token)).toEqual({ ok: false, error: 'wrong_phase' });
    // Fast-forward to the end by playing out the game.
    await host.must('start');
    let s = await host.sync();
    let guard = 0;
    while (s.phase !== 'ended' && guard++ < 300) {
      const asker = host.seat === s.turn ? host : guest;
      const ans = asker === host ? guest : host;
      if (s.phase === 'roundIntro') await host.must('startRound');
      else if (s.phase === 'roundEnd') await host.must('nextRound');
      else {
        await asker.must('flip');
        if (!asker.state!.card!.wc) { await ans.sync(); await ans.must('done'); await asker.sync(); }
        await asker.must('next');
      }
      s = await host.sync();
      await guest.sync();
    }
    const [r1, r2] = [await svc.rematch(host.code, host.token), await svc.rematch(guest.code, guest.token)];
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r1.code).toBe(r2.code);
    expect((await svc.getRoom(r1.code, host.token))).toMatchObject({ ok: true, seat: 0, state: { phase: 'lobby' } });
    expect((await svc.getRoom(r1.code, guest.token))).toMatchObject({ ok: true, seat: 1 });
    expect((await host.sync()).rematch).toBe(r1.code);
    const again = await svc.getRoom(r1.code, host.token);
    expect(again.ok && again.state.rounds).toEqual([0, 1, 2]);
  });
});

describe('route handlers', () => {
  it('wire create, join, GET and actions over HTTP', async () => {
    const { POST: create } = await import('@/app/api/rooms/route');
    const { GET } = await import('@/app/api/rooms/[code]/route');
    const { POST: action } = await import('@/app/api/rooms/[code]/[action]/route');
    const post = (body: object) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) });
    const params = (code: string, a?: string) => ({ params: Promise.resolve({ code, action: a ?? '' }) });

    const c = await (await create(post({ name: 'Sam', length: 'short' }))).json();
    expect(c).toMatchObject({ ok: true, seat: 0 });
    const j = await action(post({ name: 'Alex' }), params(c.code, 'join'));
    expect((await j.json())).toMatchObject({ ok: true, seat: 1 });
    const third = await action(post({ name: 'Eve' }), params(c.code, 'join'));
    expect(third.status).toBe(409);
    expect(await third.json()).toEqual({ ok: false, error: 'room_full' });
    const g = await GET(new Request('http://x', { headers: { 'x-player-token': c.token } }), params(c.code));
    const got = await g.json();
    expect(got).toMatchObject({ ok: true, seat: 0, state: { phase: 'lobby' } });
    expect(JSON.stringify(got)).not.toContain('tokenHash');
    const st = await action(post({ token: c.token, version: got.state.version }), params(c.code, 'start'));
    expect((await st.json()).state.phase).toBe('roundIntro');
    const bad = await action(post({ token: c.token }), params(c.code, 'explode'));
    expect(bad.status).toBe(404);
    const missing = await GET(new Request('http://x'), params('ZZZZZZ'));
    expect(missing.status).toBe(404);
  });

  it('cron cleanup requires the secret', async () => {
    const { GET } = await import('@/app/api/cron/cleanup/route');
    process.env.CRON_SECRET = 's3cret';
    expect((await GET(new Request('http://x'))).status).toBe(401);
    const ok = await GET(new Request('http://x', { headers: { authorization: 'Bearer s3cret' } }));
    expect(await ok.json()).toEqual({ ok: true, deleted: 0 });
  });
});

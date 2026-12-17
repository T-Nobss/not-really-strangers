import 'server-only';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { GameLength } from '@/content/questions';
import { CARDS_PER_ROUND } from '@/content/questions';
import {
  ACTION_TYPES, applyAction, newGameState, normalizeRounds, seededRng, toPublic,
  type Action, type ActionType, type PublicState, type RoomState, type Seat,
} from '@/lib/game';
import { CODE_ALPHABET, normalizeCode, sanitizeName } from '@/lib/names';
import { broadcastState } from './broadcast';
import { getStore, type RoomRow } from './store';

export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

export type Ok<T> = { ok: true } & T;
export type Err = { ok: false; error: string };
export type Result<T> = Ok<T> | Err;

const err = (error: string): Err => ({ ok: false, error });

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function newCode(): string {
  let c = '';
  for (let i = 0; i < 6; i++) c += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return c;
}

const freshRng = () => seededRng(randomInt(2 ** 31));

const isExpired = (row: RoomRow) => Date.now() - new Date(row.updatedAt).getTime() > ROOM_TTL_MS;

const publicOf = (row: RoomRow): PublicState => toPublic(row.code, row.version, row.state, row.lastSeen);

function seatOf(state: RoomState, token: unknown): Seat | null {
  if (typeof token !== 'string' || token.length < 10 || token.length > 100) return null;
  const h = hashToken(token);
  if (state.players[0]?.tokenHash === h) return 0;
  if (state.players[1]?.tokenHash === h) return 1;
  return null;
}

async function load(codeIn: unknown): Promise<Result<{ row: RoomRow }>> {
  const code = normalizeCode(codeIn);
  if (!code) return err('not_found');
  const row = await getStore().get(code);
  if (!row) return err('not_found');
  if (isExpired(row)) return err('expired');
  return { ok: true, row };
}

async function insertRoom(state: RoomState): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const code = newCode();
    if (await getStore().create(code, state)) return code;
  }
  throw new Error('Could not allocate a room code');
}

/* ---------------- Use cases ---------------- */

export async function createRoom(input: { name?: unknown; length?: unknown; rounds?: unknown; custom?: unknown }): Promise<Result<{ code: string; token: string; seat: 0; state: PublicState }>> {
  const name = sanitizeName(input.name);
  if (!name) return err('invalid_name');
  const length = (typeof input.length === 'string' && input.length in CARDS_PER_ROUND ? input.length : 'standard') as GameLength;
  const token = randomUUID();
  const now = new Date().toISOString();
  const state = newGameState(length, [{ name, tokenHash: hashToken(token), lastSeen: now }, null], normalizeRounds(input.rounds), {
    customWildcard: input.custom === true,
  });
  const code = await insertRoom(state);
  const row = (await getStore().touch(code, 0))!;
  return { ok: true, code, token, seat: 0, state: publicOf(row) };
}

export async function joinRoom(codeIn: unknown, input: { name?: unknown; token?: unknown }): Promise<Result<{ token: string; seat: Seat; state: PublicState }>> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const l = await load(codeIn);
    if (!l.ok) return l;
    const { row } = l;
    // Same device rejoining: hand back the existing seat.
    const existing = seatOf(row.state, input.token);
    if (existing !== null) return { ok: true, token: input.token as string, seat: existing, state: publicOf(row) };
    if (row.state.players[1]) return err('room_full');
    const name = sanitizeName(input.name);
    if (!name) return err('invalid_name');
    const token = randomUUID();
    const now = new Date().toISOString();
    const state: RoomState = { ...row.state, players: [row.state.players[0], { name, tokenHash: hashToken(token), lastSeen: now }] };
    const updated = await getStore().update(row.code, row.version, state);
    if (!updated) continue; // someone else wrote first; re-check (the seat may be gone)
    const touched = (await getStore().touch(row.code, 1)) ?? updated;
    const pub = publicOf(touched);
    await broadcastState(pub);
    return { ok: true, token, seat: 1, state: pub };
  }
  return err('busy');
}

export async function getRoom(codeIn: unknown, token?: unknown): Promise<Result<{ state: PublicState; seat: Seat | null }>> {
  const l = await load(codeIn);
  if (!l.ok) return l;
  return { ok: true, state: publicOf(l.row), seat: seatOf(l.row.state, token) };
}

export async function heartbeat(codeIn: unknown, token: unknown): Promise<Result<{ state: PublicState }>> {
  const l = await load(codeIn);
  if (!l.ok) return l;
  const seat = seatOf(l.row.state, token);
  if (seat === null) return err('not_in_room');
  const row = await getStore().touch(l.row.code, seat);
  if (!row) return err('not_found');
  const pub = publicOf(row);
  await broadcastState(pub);
  return { ok: true, state: pub };
}

export function isAction(type: string): type is ActionType {
  return (ACTION_TYPES as string[]).includes(type);
}

/**
 * Applies an intent from a player.
 * - Wrong seat / wrong phase / no passes are rejected by the reducer.
 * - Repeated taps (same idx/round as already handled) are accepted as no-ops.
 * - A write based on an older `version` than the server holds is rejected with `stale_version`.
 */
export async function act(
  codeIn: unknown,
  body: { token?: unknown; version?: unknown; idx?: unknown; round?: unknown; text?: unknown; skip?: unknown },
  type: ActionType,
): Promise<Result<{ state: PublicState; changed: boolean }>> {
  const action = { type } as Action;
  if (typeof body.idx === 'number' && Number.isInteger(body.idx)) (action as { idx?: number }).idx = body.idx;
  if (typeof body.round === 'number' && Number.isInteger(body.round)) (action as { round?: number }).round = body.round;
  if (type === 'write') {
    if (typeof body.text === 'string') (action as { text?: string }).text = body.text;
    if (body.skip === true) (action as { skip?: boolean }).skip = true;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const l = await load(codeIn);
    if (!l.ok) return l;
    const { row } = l;
    const seat = seatOf(row.state, body.token);
    if (seat === null) return err('not_in_room');

    const r = applyAction(row.state, seat, action, freshRng());
    if (!r.ok) return r;
    if (!r.changed) return { ok: true, state: publicOf(row), changed: false };
    if (typeof body.version === 'number' && body.version !== row.version) return err('stale_version');

    const updated = await getStore().update(row.code, row.version, r.state);
    if (!updated) {
      // Lost a race with a concurrent write. If the client pinned a version it is now stale;
      // otherwise retry against the fresh row.
      if (typeof body.version === 'number') return err('stale_version');
      continue;
    }
    const pub = publicOf(updated);
    await broadcastState(pub);
    return { ok: true, state: pub, changed: true };
  }
  return err('busy');
}

/** "Play again": a new room with the same two players and tokens, linked from the old one. */
export async function rematch(codeIn: unknown, token: unknown): Promise<Result<{ code: string; state: PublicState }>> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const l = await load(codeIn);
    if (!l.ok) return l;
    const { row } = l;
    if (seatOf(row.state, token) === null) return err('not_in_room');
    if (row.state.phase !== 'ended') return err('wrong_phase');
    if (row.state.rematch) {
      return { ok: true, code: row.state.rematch, state: publicOf(row) };
    }
    const now = new Date().toISOString();
    const [a, b] = row.state.players;
    const fresh = newGameState(row.state.length, [{ ...a, lastSeen: now }, b ? { ...b, lastSeen: now } : null], normalizeRounds(row.state.rounds), {
      customWildcard: !!row.state.customWildcard,
    });
    const code = await insertRoom(fresh);
    const updated = await getStore().update(row.code, row.version, { ...row.state, rematch: code });
    if (!updated) continue; // the other player probably created one first; use theirs
    const pub = publicOf(updated);
    await broadcastState(pub);
    return { ok: true, code, state: pub };
  }
  return err('busy');
}

export async function cleanupExpired(): Promise<number> {
  return getStore().deleteOlderThan(new Date(Date.now() - ROOM_TTL_MS));
}

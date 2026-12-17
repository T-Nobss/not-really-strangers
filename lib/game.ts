/**
 * Pure game logic shared by the server (online mode) and the client (pass-the-phone mode).
 * No I/O, no globals: every random choice goes through an injected RNG so tests are deterministic.
 */
import { CARDS_PER_ROUND, FINALE, ROUNDS, type GameLength } from '@/content/questions';

export type Rng = () => number;

/** Small seeded PRNG (mulberry32). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Card = { t: string; wc: boolean };
export type Seat = 0 | 1;
export type Phase = 'lobby' | 'roundIntro' | 'card' | 'roundEnd' | 'ended';

export type Player = { name: string; tokenHash: string; lastSeen: string };

export type RoomState = {
  phase: Phase;
  length: GameLength;
  players: [Player, Player | null]; // seat 0 = host
  round: number; // 0,1,2 = rounds, 3 = closing
  deck: Card[];
  idx: number;
  turn: Seat; // current asker seat (ignored on wildcards)
  cardState: 'facedown' | 'revealed';
  answererDone: boolean;
  passes: [number, number];
  kept: string[];
  /** Questions passed during this game; never redrawn. */
  discarded: string[];
  /** Code of the follow-up room created by "Play again". */
  rematch: string | null;
  /** Which of the three rounds to play (0-2), in order; the closing always follows. Absent = all three. */
  rounds?: number[];
};

export const PASSES_PER_ROUND = 2;
export const CLOSING_ROUND = 3;
export const TOTAL_STAGES = 4;

export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function sample<T>(arr: readonly T[], n: number, rng: Rng): T[] {
  return shuffle(arr, rng).slice(0, Math.min(n, arr.length));
}

export function wildcardCount(n: number): number {
  return n < 10 ? 1 : 2;
}

/** Builds the deck for a round (0-2) or the closing (3). */
export function buildDeck(round: number, length: GameLength, rng: Rng): Card[] {
  if (round === CLOSING_ROUND) {
    return [
      ...FINALE.questions.slice(0, 4).map((t) => ({ t, wc: false })),
      { t: FINALE.wildcards[0], wc: true },
    ];
  }
  const r = ROUNDS[round];
  if (!r) throw new Error(`No round ${round}`);
  const n = CARDS_PER_ROUND[length];
  const deck: Card[] = sample(r.questions, n, rng).map((t) => ({ t, wc: false }));
  for (const t of sample(r.wildcards, wildcardCount(n), rng)) {
    // Position in 1..deck.length (inclusive): never at index 0.
    const pos = 1 + Math.floor(rng() * deck.length);
    deck.splice(pos, 0, { t, wc: true });
  }
  return deck;
}

export const ALL_ROUNDS = [0, 1, 2];

/** Cleans a rounds selection: valid round indexes only, unique, in game order. Empty or invalid = all three. */
export function normalizeRounds(input: unknown): number[] {
  if (!Array.isArray(input)) return ALL_ROUNDS.slice();
  const picked = ALL_ROUNDS.filter((r) => input.includes(r));
  return picked.length ? picked : ALL_ROUNDS.slice();
}

/** Every stage this game plays, in order: the chosen rounds, then the closing. */
export function stagesOf(rounds: number[] | undefined): number[] {
  return [...normalizeRounds(rounds), CLOSING_ROUND];
}

/** The stage after `round`, or null if `round` is the closing. */
export function nextStage(round: number, rounds: number[] | undefined): number | null {
  const stages = stagesOf(rounds);
  return stages[stages.indexOf(round) + 1] ?? null;
}

export function roundInfo(round: number, rounds?: number[]): { name: string; blurb: string; label: string } {
  if (round === CLOSING_ROUND) return { name: FINALE.name, blurb: FINALE.blurb, label: 'Closing' };
  const r = ROUNDS[round];
  const chosen = normalizeRounds(rounds);
  const pos = chosen.indexOf(round);
  return { name: r.name, blurb: r.blurb, label: `Round ${pos >= 0 ? pos + 1 : r.num} of ${chosen.length}` };
}

export function questionPool(round: number): string[] {
  return round === CLOSING_ROUND ? FINALE.questions : ROUNDS[round].questions;
}

export function newGameState(
  length: GameLength,
  players: [Player, Player | null],
  rounds: number[] = ALL_ROUNDS,
): RoomState {
  const chosen = normalizeRounds(rounds);
  return {
    phase: 'lobby',
    length,
    players,
    rounds: chosen,
    round: chosen[0],
    deck: [],
    idx: 0,
    turn: 0,
    cardState: 'facedown',
    answererDone: false,
    passes: [PASSES_PER_ROUND, PASSES_PER_ROUND],
    kept: [],
    discarded: [],
    rematch: null,
  };
}

export type Action =
  | { type: 'start' }
  | { type: 'startRound' }
  | { type: 'flip'; idx?: number }
  | { type: 'done'; idx?: number }
  | { type: 'next'; idx?: number }
  | { type: 'pass'; idx?: number }
  | { type: 'keep'; idx?: number }
  | { type: 'nextRound'; round?: number };

export type ActionType = Action['type'];
export const ACTION_TYPES: ActionType[] = ['start', 'startRound', 'flip', 'done', 'next', 'pass', 'keep', 'nextRound'];

export type ApplyResult =
  | { ok: true; state: RoomState; changed: boolean }
  | { ok: false; error: string };

export type ApplyOptions = {
  /** Pass-the-phone mode: one screen, so no seat checks and no "Done answering" gate. */
  local?: boolean;
};

const ok = (state: RoomState): ApplyResult => ({ ok: true, state, changed: true });
const noop = (state: RoomState): ApplyResult => ({ ok: true, state, changed: false });
const fail = (error: string): ApplyResult => ({ ok: false, error });

export function currentCard(s: RoomState): Card | null {
  return s.phase === 'card' ? s.deck[s.idx] ?? null : null;
}

export function answerer(s: RoomState): Seat {
  return (1 - s.turn) as Seat;
}

function startRound(s: RoomState, round: number, rng: Rng): RoomState {
  return {
    ...s,
    phase: 'roundIntro',
    round,
    deck: buildDeck(round, s.length, rng),
    idx: 0,
    cardState: 'facedown',
    answererDone: false,
    passes: [PASSES_PER_ROUND, PASSES_PER_ROUND],
  };
}

/** Moves to the following card (or ends the round), resetting per-card state. */
function advance(s: RoomState, deck: Card[], idx: number, turn: Seat): RoomState {
  const base = { ...s, deck, idx, turn, cardState: 'facedown' as const, answererDone: false };
  if (idx < deck.length) return base;
  return { ...base, idx: deck.length, phase: s.round >= CLOSING_ROUND ? 'ended' : 'roundEnd' };
}

/**
 * Applies a player's intent. `seat` is who is acting (ignored in local mode).
 * Advance-type actions carry the index the client saw, so a repeated tap is a no-op.
 */
export function applyAction(
  s: RoomState,
  seat: Seat,
  action: Action,
  rng: Rng,
  opts: ApplyOptions = {},
): ApplyResult {
  const local = !!opts.local;
  const staleIdx = 'idx' in action && action.idx !== undefined && action.idx !== s.idx;

  switch (action.type) {
    case 'start': {
      if (s.phase !== 'lobby') return noop(s); // idempotent
      if (!local && seat !== 0) return fail('not_host');
      if (!s.players[1]) return fail('waiting_for_player');
      const turn: Seat = rng() < 0.5 ? 0 : 1;
      return ok({ ...startRound(s, stagesOf(s.rounds)[0], rng), turn, kept: [], discarded: [] });
    }

    case 'startRound': {
      if (s.phase !== 'roundIntro') return s.phase === 'card' ? noop(s) : fail('wrong_phase');
      return ok({ ...s, phase: 'card', idx: 0, cardState: 'facedown', answererDone: false });
    }

    case 'nextRound': {
      // `round` is the round the client saw end; once we are past it, a repeat is a no-op.
      const seen = action.round ?? s.round;
      if (s.phase === 'roundEnd' && seen === s.round) {
        const next = nextStage(s.round, s.rounds);
        if (next === null) return fail('wrong_phase');
        return ok(startRound(s, next, rng));
      }
      if (s.round > seen || (action.round === undefined && s.phase === 'roundIntro')) return noop(s);
      return fail('wrong_phase');
    }

    case 'flip': {
      if (s.phase !== 'card') return fail('wrong_phase');
      if (staleIdx) return noop(s);
      if (s.cardState === 'revealed') return noop(s);
      const card = s.deck[s.idx];
      if (!local && !card.wc && seat !== s.turn) return fail('not_your_turn');
      return ok({ ...s, cardState: 'revealed' });
    }

    case 'done': {
      if (s.phase !== 'card') return fail('wrong_phase');
      if (staleIdx) return noop(s);
      const card = s.deck[s.idx];
      if (s.cardState !== 'revealed') return fail('not_revealed');
      if (card.wc) return fail('wildcard');
      if (!local && seat !== answerer(s)) return fail('not_answerer');
      if (s.answererDone) return noop(s);
      return ok({ ...s, answererDone: true });
    }

    case 'next': {
      if (s.phase !== 'card') return s.phase === 'roundEnd' || s.phase === 'ended' ? noop(s) : fail('wrong_phase');
      if (staleIdx) return noop(s);
      const card = s.deck[s.idx];
      if (s.cardState !== 'revealed') return fail('not_revealed');
      if (!local && !card.wc && !s.answererDone) return fail('answerer_not_done');
      const turn = card.wc ? s.turn : answerer(s);
      return ok(advance(s, s.deck, s.idx + 1, turn));
    }

    case 'pass': {
      if (s.phase !== 'card') return s.phase === 'roundEnd' || s.phase === 'ended' ? noop(s) : fail('wrong_phase');
      if (staleIdx) return noop(s);
      const card = s.deck[s.idx];
      if (card.wc) {
        // "Skip": either player, unlimited, no turn change, no replacement.
        return ok(advance(s, s.deck, s.idx + 1, s.turn));
      }
      if (s.cardState !== 'revealed') return fail('not_revealed');
      const who = answerer(s);
      if (!local && seat !== who) return fail('not_answerer');
      if (s.passes[who] <= 0) return fail('no_passes');
      const passes: [number, number] = [...s.passes];
      passes[who] -= 1;
      const discarded = [...s.discarded, card.t];
      // Discard the card; pad the deck from the round's unused pool so the round keeps its length.
      const deck = s.deck.slice();
      deck.splice(s.idx, 1);
      const inDeck = new Set(deck.map((c) => c.t));
      const unused = questionPool(s.round).filter((q) => !inDeck.has(q) && !discarded.includes(q));
      if (unused.length > 0) deck.push({ t: unused[Math.floor(rng() * unused.length)], wc: false });
      // Same asker, next card in the deck (now at the same index).
      return ok(advance({ ...s, passes, discarded }, deck, s.idx, s.turn));
    }

    case 'keep': {
      if (s.phase !== 'card') return fail('wrong_phase');
      if (staleIdx) return fail('stale_card');
      if (s.cardState !== 'revealed') return fail('not_revealed');
      const t = s.deck[s.idx].t;
      const kept = s.kept.includes(t) ? s.kept.filter((k) => k !== t) : [...s.kept, t];
      return ok({ ...s, kept });
    }
  }
}

function publicCard(s: RoomState): Card | null {
  const c = currentCard(s);
  if (!c) return null;
  return s.cardState === 'revealed' ? c : { t: '', wc: c.wc };
}

/* ---------- Public view (what clients are allowed to see) ---------- */

export type PublicPlayer = { name: string; lastSeen: string };

export type PublicState = {
  code: string;
  version: number;
  phase: Phase;
  length: GameLength;
  players: [PublicPlayer, PublicPlayer | null];
  round: number;
  /** Only the current card is sent, and its text only once revealed: no peeking. */
  card: Card | null;
  idx: number;
  total: number;
  turn: Seat;
  cardState: 'facedown' | 'revealed';
  answererDone: boolean;
  passes: [number, number];
  kept: string[];
  rematch: string | null;
  /** The rounds chosen for this game (the closing always follows). */
  rounds: number[];
};

export function toPublic(
  code: string,
  version: number,
  s: RoomState,
  lastSeen: [string | null, string | null] = [null, null],
): PublicState {
  const pp = (p: Player | null, i: number): PublicPlayer | null =>
    p ? { name: p.name, lastSeen: lastSeen[i] ?? p.lastSeen } : null;
  return {
    code,
    version,
    phase: s.phase,
    length: s.length,
    players: [pp(s.players[0], 0)!, pp(s.players[1], 1)],
    round: s.round,
    card: publicCard(s),
    idx: s.idx,
    total: s.deck.length,
    turn: s.turn,
    cardState: s.cardState,
    answererDone: s.answererDone,
    passes: s.passes,
    kept: s.kept,
    rematch: s.rematch,
    rounds: normalizeRounds(s.rounds),
  };
}

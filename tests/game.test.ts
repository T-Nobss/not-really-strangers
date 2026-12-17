import { describe, expect, it } from 'vitest';
import { CARDS_PER_ROUND, FINALE, ROUNDS, type GameLength } from '@/content/questions';
import {
  applyAction, buildDeck, newGameState, nextStage, normalizeRounds, roundInfo, sanitizeQuestion, seededRng, toPublic, WRITE_PROMPT,
  type Action, type RoomState, type Seat,
} from '@/lib/game';

const P = (name: string) => ({ name, tokenHash: 'h-' + name, lastSeen: '' });
const lengths: GameLength[] = ['short', 'standard', 'long'];

function must(s: RoomState, seat: Seat, a: Action, seed = 1) {
  const r = applyAction(s, seat, a, seededRng(seed));
  if (!r.ok) throw new Error(`${a.type} by ${seat} failed: ${r.error}`);
  return r.state;
}

/** A game already sitting on its first card of round 1. */
function started(length: GameLength = 'short', seed = 7): RoomState {
  let s = newGameState(length, [P('Sam'), P('Alex')]);
  s = must(s, 0, { type: 'start' }, seed);
  return must(s, 0, { type: 'startRound' });
}

/** Moves the deck so the current card is a question (or wildcard) for focused tests. */
function onCard(s: RoomState, wc: boolean): RoomState {
  const deck = s.deck.slice();
  const i = deck.findIndex((c, j) => j >= s.idx && c.wc === wc);
  [deck[s.idx], deck[i]] = [deck[i], deck[s.idx]];
  return { ...s, deck };
}

describe('buildDeck', () => {
  for (const length of lengths) {
    it(`${length}: right number of questions and wildcards in every round`, () => {
      for (let round = 0; round < 3; round++) {
        for (let seed = 0; seed < 50; seed++) {
          const deck = buildDeck(round, length, seededRng(seed));
          const n = CARDS_PER_ROUND[length];
          expect(deck.filter((c) => !c.wc)).toHaveLength(n);
          expect(deck.filter((c) => c.wc)).toHaveLength(n < 10 ? 1 : 2);
          expect(deck[0].wc).toBe(false);
          const qs = deck.map((c) => c.t);
          expect(new Set(qs).size).toBe(qs.length);
          for (const c of deck) {
            expect((c.wc ? ROUNDS[round].wildcards : ROUNDS[round].questions)).toContain(c.t);
          }
        }
      }
    });
  }

  it('places wildcards at every non-zero position over many seeds', () => {
    const positions = new Set<number>();
    for (let seed = 0; seed < 500; seed++) {
      buildDeck(0, 'short', seededRng(seed)).forEach((c, i) => c.wc && positions.add(i));
    }
    expect(positions.has(0)).toBe(false);
    expect([...positions].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('closing deck: 4 different random closing questions, then one closing wildcard last', () => {
    const firsts = new Set<string>();
    const lastWild = new Set<string>();
    for (const length of lengths) {
      for (let seed = 0; seed < 60; seed++) {
        const deck = buildDeck(3, length, seededRng(seed));
        expect(deck).toHaveLength(5);
        const qs = deck.slice(0, 4);
        for (const c of qs) {
          expect(c.wc).toBe(false);
          expect(FINALE.questions).toContain(c.t);
        }
        expect(new Set(qs.map((c) => c.t)).size).toBe(4);
        expect(deck[4].wc).toBe(true);
        expect(FINALE.wildcards).toContain(deck[4].t);
        firsts.add(deck[0].t);
        lastWild.add(deck[4].t);
      }
    }
    // It really draws from the whole pool, not just the first few.
    expect(firsts.size).toBeGreaterThan(10);
    expect(lastWild.size).toBe(FINALE.wildcards.length);
  });

  it('is deterministic for a given seed', () => {
    expect(buildDeck(1, 'long', seededRng(42))).toEqual(buildDeck(1, 'long', seededRng(42)));
    expect(buildDeck(1, 'long', seededRng(42))).not.toEqual(buildDeck(1, 'long', seededRng(43)));
  });
});

describe('applyAction', () => {
  it('start: host only, needs both players, random first asker', () => {
    const lobby = newGameState('short', [P('Sam'), null]);
    expect(applyAction(lobby, 0, { type: 'start' }, seededRng(1))).toEqual({ ok: false, error: 'waiting_for_player' });
    const full = { ...lobby, players: [P('Sam'), P('Alex')] as RoomState['players'] };
    expect(applyAction(full, 1, { type: 'start' }, seededRng(1))).toEqual({ ok: false, error: 'not_host' });
    const turns = new Set<number>();
    for (let seed = 0; seed < 20; seed++) turns.add(must(full, 0, { type: 'start' }, seed).turn);
    expect(turns).toEqual(new Set([0, 1]));
    const s = must(full, 0, { type: 'start' });
    expect(s.phase).toBe('roundIntro');
    expect(s.deck.length).toBe(7);
  });

  it('only the asker can flip a question card; either can flip a wildcard', () => {
    const s = onCard(started(), false);
    expect(applyAction(s, (1 - s.turn) as Seat, { type: 'flip', idx: 0 }, seededRng(1)))
      .toEqual({ ok: false, error: 'not_your_turn' });
    expect(must(s, s.turn, { type: 'flip', idx: 0 }).cardState).toBe('revealed');
    const w = onCard(started(), true);
    expect(must(w, (1 - w.turn) as Seat, { type: 'flip', idx: 0 }).cardState).toBe('revealed');
  });

  it('question: Done answering gates Next, then the turn swaps', () => {
    let s = onCard(started(), false);
    const asker = s.turn;
    const ans = (1 - asker) as Seat;
    s = must(s, asker, { type: 'flip', idx: 0 });
    expect(applyAction(s, asker, { type: 'next', idx: 0 }, seededRng(1))).toEqual({ ok: false, error: 'answerer_not_done' });
    expect(applyAction(s, asker, { type: 'done', idx: 0 }, seededRng(1))).toEqual({ ok: false, error: 'not_answerer' });
    s = must(s, ans, { type: 'done', idx: 0 });
    s = must(s, asker, { type: 'next', idx: 0 });
    expect(s.idx).toBe(1);
    expect(s.turn).toBe(ans);
    expect(s.cardState).toBe('facedown');
    expect(s.answererDone).toBe(false);
  });

  it('wildcard: no gate and no turn swap', () => {
    let s = onCard(started(), true);
    const asker = s.turn;
    s = must(s, 0, { type: 'flip', idx: 0 });
    expect(applyAction(s, 0, { type: 'done', idx: 0 }, seededRng(1))).toEqual({ ok: false, error: 'wildcard' });
    s = must(s, 1, { type: 'next', idx: 0 });
    expect(s.turn).toBe(asker);
    expect(s.idx).toBe(1);
  });

  it('next is idempotent: a repeated tap with the same idx advances one card', () => {
    let s = onCard(started(), true);
    s = must(s, 0, { type: 'flip', idx: 0 });
    const once = must(s, 0, { type: 'next', idx: 0 });
    const twice = applyAction(once, 0, { type: 'next', idx: 0 }, seededRng(1));
    expect(twice).toEqual({ ok: true, state: once, changed: false });
  });

  it('pass: answerer only, decrements, no swap, keeps deck length by padding from the pool', () => {
    let s = onCard(started(), false);
    const asker = s.turn;
    const ans = (1 - asker) as Seat;
    const passed = s.deck[0].t;
    const len = s.deck.length;
    s = must(s, asker, { type: 'flip', idx: 0 });
    expect(applyAction(s, asker, { type: 'pass', idx: 0 }, seededRng(1))).toEqual({ ok: false, error: 'not_answerer' });
    s = must(s, ans, { type: 'pass', idx: 0 });
    expect(s.passes[ans]).toBe(1);
    expect(s.passes[asker]).toBe(2);
    expect(s.turn).toBe(asker);
    expect(s.idx).toBe(0);
    expect(s.cardState).toBe('facedown');
    expect(s.deck).toHaveLength(len);
    expect(s.deck.map((c) => c.t)).not.toContain(passed);
    expect(s.discarded).toEqual([passed]);
    const qs = s.deck.map((c) => c.t);
    expect(new Set(qs).size).toBe(qs.length);
  });

  it('pass: rejected when out of passes', () => {
    let s = onCard(started(), false);
    s = { ...s, passes: [0, 0] };
    s = must(s, s.turn, { type: 'flip', idx: 0 });
    expect(applyAction(s, (1 - s.turn) as Seat, { type: 'pass', idx: 0 }, seededRng(1)))
      .toEqual({ ok: false, error: 'no_passes' });
  });

  it('pass: ends the round early when the pool is exhausted', () => {
    let s = started();
    const pool = ROUNDS[0].questions;
    // Everything not in the deck has been discarded already, and we are on the last card.
    const last = s.deck.find((c) => !c.wc)!.t;
    s = { ...s, discarded: pool.filter((q) => q !== last), deck: [{ t: last, wc: false }] };
    s = must(s, s.turn, { type: 'flip', idx: 0 });
    s = must(s, (1 - s.turn) as Seat, { type: 'pass', idx: 0 });
    expect(s.phase).toBe('roundEnd');
  });

  it('wildcard skip: either player, unlimited, no passes used', () => {
    let s = onCard(started(), true);
    s = must(s, 0, { type: 'pass', idx: 0 });
    expect(s.idx).toBe(1);
    expect(s.passes).toEqual([2, 2]);
  });

  it('keep toggles the current card', () => {
    let s = onCard(started(), false);
    s = must(s, s.turn, { type: 'flip', idx: 0 });
    s = must(s, 1, { type: 'keep', idx: 0 });
    expect(s.kept).toEqual([s.deck[0].t]);
    s = must(s, 0, { type: 'keep', idx: 0 });
    expect(s.kept).toEqual([]);
  });

  it('round end -> nextRound resets passes, builds the next deck, is idempotent', () => {
    let s: RoomState = { ...started(), phase: 'roundEnd', passes: [0, 1] };
    s = must(s, 1, { type: 'nextRound', round: 0 });
    expect(s.round).toBe(1);
    expect(s.phase).toBe('roundIntro');
    expect(s.passes).toEqual([2, 2]);
    expect(ROUNDS[1].questions).toContain(s.deck[0].t);
    const again = applyAction(s, 0, { type: 'nextRound', round: 0 }, seededRng(1));
    expect(again.ok && again.changed).toBe(false);
    const intro = applyAction(s, 0, { type: 'startRound' }, seededRng(1));
    expect(intro.ok && intro.state.phase).toBe('card');
    expect(applyAction(intro.ok ? intro.state : s, 0, { type: 'startRound' }, seededRng(1))).toMatchObject({ ok: true, changed: false });
  });

  it('plays a whole game in order and ends after the closing', () => {
    let s = newGameState('short', [P('A'), P('B')]);
    s = must(s, 0, { type: 'start' });
    const seen: string[] = [];
    let guard = 0;
    while (s.phase !== 'ended' && guard++ < 500) {
      if (s.phase === 'roundIntro') s = must(s, 1, { type: 'startRound' });
      else if (s.phase === 'roundEnd') { seen.push('end' + s.round); s = must(s, 0, { type: 'nextRound', round: s.round }); }
      else {
        const card = s.deck[s.idx];
        const asker = s.turn;
        s = must(s, asker, { type: 'flip', idx: s.idx });
        if (!card.wc) s = must(s, (1 - asker) as Seat, { type: 'done', idx: s.idx });
        s = must(s, asker, { type: 'next', idx: s.idx });
        if (!card.wc) expect(s.turn).toBe(1 - asker);
      }
    }
    expect(seen).toEqual(['end0', 'end1', 'end2']);
    expect(s.phase).toBe('ended');
    expect(s.round).toBe(3);
  });

  it('local mode skips seat checks and the Done gate, and charges the answerer for passes', () => {
    let s = onCard(started(), false);
    const ans = (1 - s.turn) as Seat;
    const L = { local: true };
    s = applyAction(s, 0, { type: 'flip' }, seededRng(1), L).ok ? (applyAction(s, 0, { type: 'flip' }, seededRng(1), L) as any).state : s;
    expect(s.cardState).toBe('revealed');
    const r = applyAction(s, 0, { type: 'pass' }, seededRng(1), L);
    expect(r.ok && r.state.passes[ans]).toBe(1);
    const n = applyAction(s, 0, { type: 'next' }, seededRng(1), L);
    expect(n.ok && n.state.idx).toBe(1);
  });

  it('toPublic hides token hashes and upcoming cards', () => {
    const s = started();
    const pub = toPublic('ABCDEF', 3, s);
    const json = JSON.stringify(pub);
    expect(json).not.toContain('tokenHash');
    expect(json).not.toContain('h-Sam');
    expect(pub.card).toEqual({ t: '', wc: false });
    expect(json).not.toContain(s.deck[0].t);
    expect(json).not.toContain(s.deck[1].t);
    const flipped = toPublic('ABCDEF', 4, must(s, s.turn, { type: 'flip', idx: 0 }));
    expect(flipped.card).toEqual(s.deck[0]);
    expect(pub.total).toBe(s.deck.length);
  });
});

describe('choosing rounds', () => {
  /** Plays a whole game and returns the stages in the order they were played. */
  function playAll(rounds: number[]) {
    let s = newGameState('short', [P('A'), P('B')], rounds);
    s = must(s, 0, { type: 'start' });
    const stages: number[] = [];
    for (let guard = 0; s.phase !== 'ended' && guard < 500; guard++) {
      if (s.phase === 'roundIntro') { stages.push(s.round); s = must(s, 1, { type: 'startRound' }); }
      else if (s.phase === 'roundEnd') s = must(s, 0, { type: 'nextRound', round: s.round });
      else {
        const card = s.deck[s.idx];
        s = must(s, s.turn, { type: 'flip', idx: s.idx });
        if (!card.wc) s = must(s, (1 - s.turn) as Seat, { type: 'done', idx: s.idx });
        s = must(s, s.turn, { type: 'next', idx: s.idx });
      }
    }
    expect(s.phase).toBe('ended');
    return stages;
  }

  it('plays only the chosen rounds, in order, then the closing', () => {
    expect(playAll([2])).toEqual([2, 3]);
    expect(playAll([0, 2])).toEqual([0, 2, 3]);
    expect(playAll([2, 0])).toEqual([0, 2, 3]); // always in game order
    expect(playAll([0, 1, 2])).toEqual([0, 1, 2, 3]);
  });

  it('decks come from the chosen round', () => {
    let s = newGameState('short', [P('A'), P('B')], [1]);
    s = must(s, 0, { type: 'start' });
    expect(s.round).toBe(1);
    for (const c of s.deck) expect([...ROUNDS[1].questions, ...ROUNDS[1].wildcards]).toContain(c.t);
  });

  it('normalizes bad selections to all three', () => {
    expect(normalizeRounds(undefined)).toEqual([0, 1, 2]);
    expect(normalizeRounds([])).toEqual([0, 1, 2]);
    expect(normalizeRounds(['x', 7, 3])).toEqual([0, 1, 2]);
    expect(normalizeRounds([2, 2, 0, 3])).toEqual([0, 2]);
  });

  it('labels rounds by position in the selection', () => {
    expect(roundInfo(2, [2]).label).toBe('Round 1 of 1');
    expect(roundInfo(2, [0, 2]).label).toBe('Round 2 of 2');
    expect(roundInfo(1).label).toBe('Round 2 of 3');
    expect(roundInfo(3, [1]).label).toBe('Closing');
    expect(nextStage(0, [0, 2])).toBe(2);
    expect(nextStage(2, [0, 2])).toBe(3);
    expect(nextStage(3, [0, 2])).toBeNull();
  });

  it('games saved before this feature (no rounds field) still play all three', () => {
    let s = newGameState('short', [P('A'), P('B')]);
    delete s.rounds;
    s = must(s, 0, { type: 'start' });
    expect(s.round).toBe(0);
    expect(toPublic('X', 1, s).rounds).toEqual([0, 1, 2]);
    expect(nextStage(0, s.rounds)).toBe(1);
  });
});

describe('write-your-own wildcard', () => {
  /** A game sitting on a revealed write card in round 1. */
  function onWriteCard(seed = 3) {
    let s = newGameState('short', [P('Sam'), P('Alex')], [0], { customWildcard: true });
    s = must(s, 0, { type: 'start' }, seed);
    s = must(s, 0, { type: 'startRound' });
    const i = s.deck.findIndex((c) => c.write);
    s = { ...s, idx: i };
    return must(s, 1, { type: 'flip', idx: i });
  }

  it('is placed once, in a chosen round, never first; absent when turned off', () => {
    for (let seed = 0; seed < 40; seed++) {
      let s = newGameState('short', [P('A'), P('B')], [1, 2], { customWildcard: true });
      s = must(s, 0, { type: 'start' }, seed);
      expect([1, 2]).toContain(s.writeRound);
      const decks = [s.deck];
      if (s.writeRound === 2) {
        s = { ...s, phase: 'roundEnd' };
        s = must(s, 0, { type: 'nextRound', round: 1 }, seed);
        decks.push(s.deck);
      }
      const writes = decks.flat().filter((c) => c.write);
      expect(writes).toHaveLength(1);
      expect(decks.at(-1)![0].write).toBeUndefined();
    }
    const off = must(newGameState('short', [P('A'), P('B')]), 0, { type: 'start' });
    expect(off.deck.some((c) => c.write)).toBe(false);
  });

  it('collects one question per player, hides them until asked, then deals them next', () => {
    let s = onWriteCard();
    const idx = s.idx;
    const asker = s.turn;
    expect(applyAction(s, 0, { type: 'next', idx }, seededRng(1))).toEqual({ ok: false, error: 'write_pending' });
    s = must(s, 0, { type: 'write', idx, text: '  What is   your secret talent? ' });
    // Waiting for the other player: the text is not public, only the status.
    const pub = toPublic('X', 1, s);
    expect(pub.writing).toEqual(['done', 'pending']);
    expect(JSON.stringify(pub)).not.toContain('secret talent');
    s = must(s, 1, { type: 'write', idx, text: 'Where should we go next?' });
    // Both in: the written cards are next, the current asker's first, then the game goes on.
    expect(s.idx).toBe(idx + 1);
    const first = s.deck[idx + 1];
    const second = s.deck[idx + 2];
    expect(first.by).toBe(asker);
    expect([first.t, second.t].sort()).toEqual(['What is your secret talent?', 'Where should we go next?']);
    expect(s.written).toEqual([null, null]);
    expect(s.turn).toBe(asker);
  });

  it('written questions are asked by their author and do not use up a turn', () => {
    let s = onWriteCard();
    const turnBefore = s.turn;
    s = must(s, 0, { type: 'write', idx: s.idx, text: 'Q from Sam?' });
    s = must(s, 1, { type: 'write', idx: s.idx, text: 'Q from Alex?' });
    for (let k = 0; k < 2; k++) {
      const card = s.deck[s.idx];
      const author = card.by!;
      expect(applyAction(s, (1 - author) as Seat, { type: 'flip', idx: s.idx }, seededRng(1))).toEqual({ ok: false, error: 'not_your_turn' });
      s = must(s, author, { type: 'flip', idx: s.idx });
      s = must(s, (1 - author) as Seat, { type: 'done', idx: s.idx });
      s = must(s, author, { type: 'next', idx: s.idx });
    }
    expect(s.turn).toBe(turnBefore);
  });

  it('skipping: one skip deals only the other card; two skips deal none', () => {
    let s = onWriteCard();
    const len = s.deck.length;
    s = must(s, 0, { type: 'write', idx: s.idx, skip: true });
    expect(toPublic('X', 1, s).writing).toEqual(['skipped', 'pending']);
    s = must(s, 1, { type: 'write', idx: s.idx, text: 'Only mine?' });
    expect(s.deck).toHaveLength(len + 1);
    expect(s.deck[s.idx]).toEqual({ t: 'Only mine?', wc: false, by: 1 });

    let t = onWriteCard();
    const tl = t.deck.length;
    t = must(t, 0, { type: 'write', idx: t.idx, skip: true });
    t = must(t, 1, { type: 'write', idx: t.idx, skip: true });
    expect(t.deck).toHaveLength(tl);
  });

  it('rejects empty questions, caps length, and ignores late duplicates', () => {
    const s = onWriteCard();
    expect(applyAction(s, 0, { type: 'write', idx: s.idx, text: '   ' }, seededRng(1))).toEqual({ ok: false, error: 'empty_question' });
    expect(sanitizeQuestion('a'.repeat(500))).toHaveLength(200);
    expect(sanitizeQuestion('hi\u0000\nthere')).toBe('hi there');
    const done = must(must(s, 0, { type: 'write', idx: s.idx, text: 'A?' }), 1, { type: 'write', idx: s.idx, text: 'B?' });
    expect(applyAction(done, 0, { type: 'write', idx: s.idx, text: 'A?' }, seededRng(1))).toMatchObject({ ok: true, changed: false });
  });

  it('passing a written question costs the answerer a pass and is not replaced', () => {
    let s = onWriteCard();
    s = must(s, 0, { type: 'write', idx: s.idx, text: 'Q0?' });
    s = must(s, 1, { type: 'write', idx: s.idx, text: 'Q1?' });
    const card = s.deck[s.idx];
    const len = s.deck.length;
    s = must(s, card.by!, { type: 'flip', idx: s.idx });
    const ans = (1 - card.by!) as Seat;
    s = must(s, ans, { type: 'pass', idx: s.idx });
    expect(s.passes[ans]).toBe(1);
    expect(s.deck).toHaveLength(len - 1);
    expect(s.deck.map((c) => c.t)).not.toContain(card.t);
  });

  it('works on one phone: local writes go to whoever has not written', () => {
    const s = onWriteCard();
    const r = applyAction(s, s.turn, { type: 'write', idx: s.idx, text: 'Mine?' }, seededRng(1), { local: true });
    expect(r.ok && toPublic('X', 1, r.state).writing![s.turn]).toBe('done');
    expect(s.deck[s.idx].t).toBe(WRITE_PROMPT);
  });
});


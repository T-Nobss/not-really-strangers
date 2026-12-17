/** Content validation. Runs before every build (`prebuild`), so bad content fails the deploy. */
import { describe, expect, it } from 'vitest';
import { FINALE, ROUNDS } from '@/content/questions';

describe('content', () => {
  it('has three rounds numbered 1-3', () => {
    expect(ROUNDS.map((r) => r.num)).toEqual([1, 2, 3]);
    expect(ROUNDS.map((r) => r.id)).toEqual(['perception', 'connection', 'reflection']);
  });

  for (const r of ROUNDS) {
    describe(r.name, () => {
      it('has at least 14 questions and 2 wildcards', () => {
        expect(r.questions.length).toBeGreaterThanOrEqual(14);
        expect(r.wildcards.length).toBeGreaterThanOrEqual(2);
      });
      it('has no empty strings', () => {
        for (const s of [...r.questions, ...r.wildcards, r.name, r.blurb]) expect(s.trim()).not.toBe('');
      });
      it('has no duplicates within the round', () => {
        const all = [...r.questions, ...r.wildcards].map((s) => s.trim().toLowerCase());
        expect(new Set(all).size).toBe(all.length);
      });
      it('wildcards carry no WILDCARD: prefix', () => {
        for (const w of r.wildcards) expect(w).not.toMatch(/^\s*wildcard\s*:/i);
      });
    });
  }

  it('finale has 4+ questions and a wildcard', () => {
    expect(FINALE.questions.length).toBeGreaterThanOrEqual(4);
    expect(FINALE.wildcards.length).toBeGreaterThanOrEqual(1);
    for (const s of [...FINALE.questions, ...FINALE.wildcards]) expect(s.trim()).not.toBe('');
    expect(new Set(FINALE.questions).size).toBe(FINALE.questions.length);
  });

  it('blank-fill questions use exactly 10 underscores', () => {
    const all = [...ROUNDS.flatMap((r) => [...r.questions, ...r.wildcards]), ...FINALE.questions];
    for (const q of all) {
      const runs = q.match(/_+/g) ?? [];
      for (const run of runs) expect(run).toBe('__________');
    }
  });
});

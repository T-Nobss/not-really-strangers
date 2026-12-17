'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { GameLength } from '@/content/questions';
import { GameView } from '@/components/GameView';
import { LengthPicker } from '@/components/LengthPicker';
import { RoundsPicker } from '@/components/RoundsPicker';
import { CustomToggle } from '@/components/CustomToggle';
import type { ActionExtra } from '@/components/GameView';
import { Shell } from '@/components/Shell';
import { applyAction, newGameState, normalizeRounds, seededRng, toPublic, type Action, type ActionType, type RoomState, type Seat } from '@/lib/game';
import { sanitizeName } from '@/lib/names';
import { LOCAL_GAME_KEY, lsDel, lsGet, lsSet, NAME_KEY } from '@/lib/client/storage';

/** Pass-the-phone mode: fully client-side, no server. Progress is saved to localStorage. */

const rng = () => seededRng((Math.random() * 2 ** 31) | 0);
const player = (name: string) => ({ name, tokenHash: '', lastSeen: '' });

function load(): RoomState | null {
  try {
    const raw = lsGet(LOCAL_GAME_KEY);
    const s = raw ? (JSON.parse(raw) as RoomState) : null;
    return s && Array.isArray(s.deck) && s.players?.[1] ? s : null;
  } catch {
    return null;
  }
}

export default function PlayPage() {
  const router = useRouter();
  const [state, setState] = useState<RoomState | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // /play?new=1 ("Pass the phone" on the start page) always begins a new game: show setup.
    // The saved game is only replaced once the new one actually starts.
    // Plain /play ("Resume") continues the saved game.
    const fresh = new URLSearchParams(window.location.search).has('new');
    setState(fresh ? null : load());
    setReady(true);
  }, []);

  useEffect(() => {
    if (state) lsSet(LOCAL_GAME_KEY, JSON.stringify(state));
  }, [state]);

  const start = (a: string, b: string, length: GameLength, rounds: number[], custom: boolean) => {
    const fresh = newGameState(length, [player(a), player(b)], rounds, { customWildcard: custom });
    const r = applyAction(fresh, 0, { type: 'start' }, rng(), { local: true });
    if (r.ok) {
      setState(r.state);
      // Drop ?new=1 so a reload resumes this game instead of showing setup again.
      if (window.location.search) router.replace('/play');
    }
  };

  const onAction = (type: ActionType, extra?: ActionExtra) => {
    if (!state) return;
    let seat: Seat = state.turn;
    let action: Action = { type } as Action;
    if (type === 'write') {
      // One phone: whoever hasn't written yet, the asker first.
      const w = state.written ?? [null, null];
      seat = ([state.turn, (1 - state.turn) as Seat] as Seat[]).find((x) => w[x] === null) ?? state.turn;
      action = { type: 'write', text: extra?.text, skip: extra?.skip };
    }
    const r = applyAction(state, seat, action, rng(), { local: true });
    if (r.ok && r.changed) setState(r.state);
  };

  if (!ready) return <Shell footer={false}>{null}</Shell>;

  if (!state) return <Setup onStart={start} />;

  const leave = () => router.push('/');
  const playAgain = () => {
    lsDel(LOCAL_GAME_KEY);
    start(state.players[0].name, state.players[1]!.name, state.length, normalizeRounds(state.rounds), !!state.customWildcard);
  };

  return (
    <Shell footer={state.phase === 'roundIntro' || state.phase === 'ended'}>
      <GameView s={toPublic('LOCAL', 0, state)} mode="local" busy={null} onAction={onAction} onLeave={leave} onPlayAgain={playAgain} />
    </Shell>
  );
}

function Setup({ onStart }: { onStart: (a: string, b: string, length: GameLength, rounds: number[], custom: boolean) => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [length, setLength] = useState<GameLength>('standard');
  const [rounds, setRounds] = useState<number[]>([0, 1, 2]);
  const [custom, setCustom] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => setA(lsGet(NAME_KEY) ?? ''), []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const na = sanitizeName(a);
    const nb = sanitizeName(b);
    if (!na || !nb) return setError('Please enter both names.');
    lsSet(NAME_KEY, na);
    onStart(na, nb, length, rounds, custom);
  };

  return (
    <Shell>
      <form className="center-screen" onSubmit={submit} noValidate>
        <div className="stack">
          <p className="eyebrow">Pass the phone</p>
          <h1 className="title-sm">Who’s playing?</h1>
          <p className="muted small">One phone, two people. Hand it over when it says whose turn it is.</p>
        </div>
        <div className="stack-lg">
          <div className="field">
            <label htmlFor="p1">Player 1</label>
            <input id="p1" className="input" maxLength={20} value={a} onChange={(e) => setA(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="p2">Player 2</label>
            <input id="p2" className="input" maxLength={20} value={b} onChange={(e) => setB(e.target.value)} />
          </div>
          <RoundsPicker value={rounds} onChange={setRounds} />
          <LengthPicker value={length} onChange={setLength} rounds={rounds.length} />
          <CustomToggle value={custom} onChange={setCustom} />
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary" type="submit">
          Start game
        </button>
      </form>
    </Shell>
  );
}

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { copyText, GameView, type ActionExtra } from '@/components/GameView';
import { Shell } from '@/components/Shell';
import { LENGTH_LABELS } from '@/content/questions';
import { roundsLabel } from '@/components/RoundsPicker';
import type { ActionType, PublicState, Seat } from '@/lib/game';
import { api, ERROR_TEXT, type RoomResponse } from '@/lib/client/api';
import { subscribeRoom, type ConnStatus } from '@/lib/client/realtime';
import { getToken, lsGet, lsSet, NAME_KEY, setToken } from '@/lib/client/storage';

const HEARTBEAT_MS = 20_000;
const AWAY_AFTER_MS = 50_000;

type Fatal = 'not_found' | 'expired' | 'room_full' | null;

export function RoomClient({ code }: { code: string }) {
  const router = useRouter();
  const [state, setState] = useState<PublicState | null>(null);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [fatal, setFatal] = useState<Fatal>(null);
  const [conn, setConn] = useState<ConnStatus>('connecting');
  const [busy, setBusy] = useState<ActionType | 'rematch' | 'join' | null>(null);
  const [notice, setNotice] = useState('');
  const [, setTick] = useState(0);
  const token = useRef<string | null>(null);
  const latest = useRef<PublicState | null>(null);
  const inFlight = useRef(false);

  /** Accept a state only if it is not older than what we have (heartbeats share a version). */
  const accept = useCallback((s: PublicState) => {
    if (latest.current && s.version < latest.current.version) return;
    latest.current = s;
    setState(s);
  }, []);

  const refetch = useCallback(async (): Promise<boolean> => {
    const r = await api<RoomResponse>(`/api/rooms/${code}`, { token: token.current ?? undefined });
    if (!r.ok) {
      if (r.error === 'not_found' || r.error === 'expired') setFatal(r.error);
      return r.error !== 'network';
    }
    setFatal(null);
    // A refetch is authoritative: allow it to replace a newer-looking state only if truly newer or equal.
    accept(r.state);
    setSeat(r.seat);
    return true;
  }, [code, accept]);

  // Initial load + realtime subscription.
  useEffect(() => {
    token.current = getToken(code);
    let alive = true;
    void refetch().then((ok) => alive && !ok && setConn('offline'));
    const unsub = subscribeRoom({ code, onState: accept, onStatus: setConn, refetch });
    return () => {
      alive = false;
      unsub();
    };
  }, [code, refetch, accept]);

  // Heartbeat while we hold a seat; refresh when the tab comes back.
  useEffect(() => {
    if (seat === null) return;
    const beat = async () => {
      const r = await api<{ state: PublicState }>(`/api/rooms/${code}/heartbeat`, { body: { token: token.current } });
      if (r.ok) accept(r.state);
    };
    void beat();
    const id = setInterval(beat, HEARTBEAT_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void beat();
        void refetch();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onVis);
    };
  }, [seat, code, accept, refetch]);

  // Re-render periodically so presence dots age out.
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 10_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  const act = useCallback(
    async (type: ActionType, extra?: ActionExtra) => {
      const s = latest.current;
      if (!s || inFlight.current) return;
      inFlight.current = true;
      setBusy(type);
      const intent = { idx: s.idx, round: s.round };
      const send = (version: number) =>
        api<{ state: PublicState }>(`/api/rooms/${code}/${type}`, { body: { token: token.current, version, ...intent, ...extra } });
      let r = await send(s.version);
      if (!r.ok && r.error === 'stale_version') {
        await refetch();
        // Retry once against fresh state. The intent's idx/round keep this safe: if the card
        // moved on meanwhile, the server treats it as a no-op. (Keep is a toggle, so never retried.)
        if (type !== 'keep' && latest.current) r = await send(latest.current.version);
      }
      if (r.ok) accept(r.state);
      else if (r.error !== 'stale_version') setNotice(ERROR_TEXT[r.error] ?? 'That didn’t work. Try again.');
      inFlight.current = false;
      setBusy(null);
    },
    [code, refetch, accept],
  );

  const join = async (name: string) => {
    setBusy('join');
    const r = await api<{ token: string; seat: Seat; state: PublicState }>(`/api/rooms/${code}/join`, {
      body: { name, token: token.current ?? undefined },
    });
    setBusy(null);
    if (!r.ok) {
      if (r.error === 'room_full' || r.error === 'not_found' || r.error === 'expired') setFatal(r.error);
      else setNotice(ERROR_TEXT[r.error] ?? ERROR_TEXT.server_error);
      return;
    }
    token.current = r.token;
    setToken(code, r.token);
    lsSet(NAME_KEY, name.trim());
    setSeat(r.seat);
    accept(r.state);
  };

  const playAgain = async () => {
    const s = latest.current;
    if (!s) return;
    let next = s.rematch;
    if (!next) {
      setBusy('rematch');
      const r = await api<{ code: string }>(`/api/rooms/${code}/rematch`, { body: { token: token.current } });
      setBusy(null);
      if (!r.ok) return setNotice(ERROR_TEXT[r.error] ?? ERROR_TEXT.server_error);
      next = r.code;
    }
    // Same players, same token: carry it over to the new room.
    if (token.current) setToken(next, token.current);
    router.push(`/r/${next}`);
  };

  const leave = () => router.push('/');

  /* ---------- Render ---------- */

  if (fatal) return <FatalScreen kind={fatal} />;
  if (!state) {
    return (
      <Shell footer={false}>
        <div className="center-screen" aria-busy="true">
          <p className="muted" style={{ textAlign: 'center' }}>
            {conn === 'offline' ? 'Can’t reach the server. Retrying…' : 'Loading room…'}
          </p>
        </div>
      </Shell>
    );
  }

  if (seat === null) {
    if (state.phase === 'lobby' && !state.players[1]) {
      return <JoinScreen host={state.players[0].name} busy={busy === 'join'} onJoin={join} notice={notice} />;
    }
    return <FatalScreen kind="room_full" />;
  }

  const other = (1 - seat) as Seat;
  const otherPlayer = state.players[other];
  const otherAway = !!otherPlayer && Date.now() - new Date(otherPlayer.lastSeen).getTime() > AWAY_AFTER_MS;
  const meOnline = conn === 'live' || conn === 'connecting';

  const isAway = (i: number) => (i === seat ? !meOnline : otherAway);
  const banners = (
    <>
      {!meOnline && conn === 'offline' && <p className="banner">Connection lost. Reconnecting…</p>}
      {otherAway && state.phase !== 'ended' && <p className="banner">{otherPlayer!.name} dropped off, waiting…</p>}
      {notice && (
        <p className="banner" role="status">
          {notice}
        </p>
      )}
    </>
  );
  const status = (
    <>
      <div className="presence" aria-label="Connection status">
        {state.players.map((p, i) =>
          p ? (
            <span key={i}>
              <span className={`dot${isAway(i) ? ' away' : ''}`} aria-hidden="true" />
              {p.name}
              {i === seat ? ' (you)' : ''}
              <span className="sr-only">{isAway(i) ? ', reconnecting' : ', connected'}</span>
            </span>
          ) : null,
        )}
      </div>
      {banners}
    </>
  );

  if (state.phase === 'lobby') {
    return <Lobby state={state} seat={seat} isAway={isAway} status={banners} busy={busy === 'start'} onStart={() => act('start')} />;
  }

  return (
    <Shell footer={state.phase === 'roundIntro' || state.phase === 'ended'}>
      {state.phase === 'ended' && state.rematch && (
        <p className="banner">A new game is ready. Tap Play again to join.</p>
      )}
      <GameView
        s={state}
        mode="online"
        me={seat}
        busy={busy === 'join' ? null : busy}
        onAction={act}
        onLeave={leave}
        onPlayAgain={playAgain}
        status={status}
      />
    </Shell>
  );
}

/* ---------- Lobby ---------- */

type LobbyProps = { state: PublicState; seat: Seat; isAway: (i: number) => boolean; status: React.ReactNode; busy: boolean; onStart: () => void };

function Lobby({ state, seat, isAway, status, busy, onStart }: LobbyProps) {
  const [shared, setShared] = useState('');
  const host = state.players[0];
  const guest = state.players[1];
  const url = typeof window !== 'undefined' ? `${window.location.origin}/r/${state.code}` : '';

  const share = async () => {
    const data = { title: 'Not Really Strangers', text: `Play Not Really Strangers with me. Room ${state.code}`, url };
    if (navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    setShared((await copyText(url)) ? 'Link copied' : 'Couldn’t copy. Share the code instead.');
  };

  return (
    <Shell>
      <div className="center-screen">
        <div className="stack">
          <p className="eyebrow">
            Lobby · {roundsLabel(state.rounds)} · {LENGTH_LABELS[state.length]}
            {state.customWildcard ? ' · Write-your-own' : ''}
          </p>
          <h1 className="title-sm">{guest ? 'Ready when you are' : 'Invite your person'}</h1>
        </div>
        <div className="code-box">
          <p className="eyebrow">Room code</p>
          <p className="code" aria-label={`Room code ${state.code.split('').join(' ')}`}>
            {state.code}
          </p>
          <button className="btn btn-secondary" onClick={share}>
            Share link
          </button>
          <p className="small muted" role="status" style={{ marginTop: 8, minHeight: '1.5em' }}>
            {shared}
          </p>
        </div>
        <div className="slots" aria-label="Players">
          <div className="slot">
            <PlayerName name={host.name} you={seat === 0} away={isAway(0)} />
            <span className="slot-role">Host</span>
          </div>
          {guest ? (
            <div className="slot">
              <PlayerName name={guest.name} you={seat === 1} away={isAway(1)} />
              <span className="slot-role">Guest</span>
            </div>
          ) : (
            <div className="slot empty">Waiting for someone to join…</div>
          )}
        </div>
        {status}
        {seat === 0 ? (
          <button className="btn btn-primary" disabled={!guest || busy} onClick={onStart}>
            {guest ? 'Start game' : 'Waiting for a player…'}
          </button>
        ) : (
          <p className="muted" style={{ textAlign: 'center' }} role="status">
            Waiting for {host.name} to start
          </p>
        )}
      </div>
    </Shell>
  );
}

function PlayerName({ name, you, away }: { name: string; you: boolean; away: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <span className={`dot${away ? ' away' : ''}`} aria-hidden="true" />
      {name}
      {you ? ' (you)' : ''}
      <span className="sr-only">{away ? ', reconnecting' : ', connected'}</span>
    </span>
  );
}

/* ---------- Join ---------- */

function JoinScreen({ host, busy, onJoin, notice }: { host: string; busy: boolean; onJoin: (name: string) => void; notice: string }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  useEffect(() => setName(lsGet(NAME_KEY) ?? ''), []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError(ERROR_TEXT.invalid_name);
    onJoin(name);
  };
  return (
    <Shell fanNotice>
      <form className="center-screen" onSubmit={submit} noValidate>
        <div className="stack">
          <p className="eyebrow">You’re invited</p>
          <h1 className="title-sm">{host} wants to play</h1>
          <p className="muted">Not Really Strangers is a question game for two. Enter your name to join.</p>
        </div>
        <div className="field">
          <label htmlFor="jname">Your name</label>
          <input id="jname" className="input" maxLength={20} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {(error || notice) && (
          <p className="form-error" role="alert">
            {error || notice}
          </p>
        )}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Joining…' : 'Join game'}
        </button>
      </form>
    </Shell>
  );
}

/* ---------- Errors ---------- */

function FatalScreen({ kind }: { kind: Exclude<Fatal, null> }) {
  const copy = {
    not_found: { h: 'Room not found', p: 'Check the code or ask for a new link.' },
    expired: { h: 'This room has expired', p: 'Rooms close 24 hours after the last activity. Start a new one.' },
    room_full: { h: 'This room is full', p: 'Two people are already playing here. You can start your own room.' },
  }[kind];
  return (
    <Shell>
      <div className="center-screen">
        <div className="stack">
          <h1 className="title-sm">{copy.h}</h1>
          <p className="lede">{copy.p}</p>
        </div>
        <div className="stack">
          <Link href="/create" className="btn btn-primary">
            Create a room
          </Link>
          <Link href="/" className="btn btn-secondary">
            Back to start
          </Link>
        </div>
      </div>
    </Shell>
  );
}

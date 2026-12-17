'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CLOSING_ROUND, nextStage, PASSES_PER_ROUND, roundInfo, type ActionType, type PublicState, type Seat } from '@/lib/game';

export type Mode = 'online' | 'local';

type Props = {
  s: PublicState;
  mode: Mode;
  /** Online: which seat this device holds. */
  me?: Seat;
  /** The action currently awaiting a server response (its button is disabled). */
  busy: ActionType | 'rematch' | null;
  onAction: (t: ActionType) => void;
  onLeave: () => void;
  onPlayAgain: () => void;
  /** Presence indicator, banners, etc. */
  status?: ReactNode;
};

export function GameView(props: Props) {
  const { s } = props;
  const names = [s.players[0].name, s.players[1]?.name ?? 'Player 2'] as const;
  const live = useAnnouncer(s, names);

  return (
    <>
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {live}
      </div>
      {s.phase === 'roundIntro' && <RoundIntro {...props} />}
      {s.phase === 'card' && <CardScreen {...props} names={names} />}
      {s.phase === 'roundEnd' && <Breath {...props} />}
      {s.phase === 'ended' && <EndScreen {...props} names={names} />}
    </>
  );
}

/* ---------- Round intro ---------- */

function RoundIntro({ s, busy, onAction, status, onLeave }: Props) {
  const info = roundInfo(s.round, s.rounds);
  const isClosing = s.round === CLOSING_ROUND;
  return (
    <div className="center-screen">
      {status}
      <div className="stack-lg">
        <p className="eyebrow">{info.label}</p>
        <h1 className="title">{info.name}</h1>
        <p className="lede">{info.blurb}</p>
        <p className="small muted">
          {isClosing
            ? 'The closing cards are played in order.'
            : `Each of you has ${PASSES_PER_ROUND} passes this round.`}{' '}
          Wildcards can always be skipped.
        </p>
      </div>
      <div className="stack">
        <button className="btn btn-primary" disabled={busy === 'startRound'} onClick={() => onAction('startRound')}>
          {isClosing ? 'Start the closing' : 'Start round'}
        </button>
        <button className="link-btn leave" onClick={onLeave}>
          Leave game
        </button>
      </div>
    </div>
  );
}

/* ---------- Card screen ---------- */

function CardScreen({ s, mode, me, busy, onAction, onLeave, status, names }: Props & { names: readonly [string, string] }) {
  const card = s.card!;
  const info = roundInfo(s.round, s.rounds);
  const asker = s.turn;
  const answerer = (1 - asker) as Seat;
  const online = mode === 'online';
  const revealed = s.cardState === 'revealed';
  const isAsker = online && me === asker;
  const isAnswerer = online && me === answerer;
  const kept = s.kept.includes(card.t);
  const progress = ((s.idx + (revealed ? 1 : 0.5)) / Math.max(1, s.total)) * 100;

  const canFlip = !revealed && (!online || card.wc || isAsker);

  let turnLine: ReactNode;
  let hint: ReactNode = null;
  if (card.wc) {
    turnLine = <strong>Wildcard: for both of you</strong>;
  } else {
    turnLine = (
      <span>
        <strong>{names[asker]}</strong>, ask {names[answerer]}
      </span>
    );
    if (isAsker) hint = revealed ? 'Read it out loud' : 'You’re asking. Tap the card to draw.';
    if (isAnswerer) hint = revealed ? 'You’re answering' : `Waiting for ${names[asker]} to draw…`;
  }

  // Primary button
  let primary: { label: string; action: ActionType; disabled?: boolean };
  if (!revealed) {
    primary = canFlip
      ? { label: card.wc ? 'Reveal wildcard' : 'Draw card', action: 'flip' }
      : { label: `Waiting for ${names[asker]} to draw…`, action: 'flip', disabled: true };
  } else if (online && !card.wc && !s.answererDone) {
    primary = isAnswerer
      ? { label: 'Done answering', action: 'done' }
      : { label: `Waiting for ${names[answerer]} to answer…`, action: 'next', disabled: true };
  } else {
    primary = { label: s.idx + 1 >= s.total ? (s.round === CLOSING_ROUND ? 'Finish' : 'Finish round') : 'Next card', action: 'next' };
  }

  const showPass = revealed && (card.wc || !online || isAnswerer);
  const passesLeft = s.passes[answerer];

  return (
    <div className="game">
      <header className="topbar">
        <div className="topbar-row">
          <h1 className="topbar-title">{info.name}</h1>
          <span className="count" aria-label={`Card ${Math.min(s.idx + 1, s.total)} of ${s.total}`}>
            {Math.min(s.idx + 1, s.total)} / {s.total}
          </span>
        </div>
        <div className="progress" aria-hidden="true">
          <div style={{ width: `${progress}%` }} />
        </div>
      </header>
      {status}
      <p className="turn">
        <span className="who">{turnLine}</span>
        <span className="hint">{hint ?? '\u00a0'}</span>
      </p>

      <CardStage
        key={`${s.round}-${s.idx}-${s.passes[0]}-${s.passes[1]}`}
        text={card.t}
        wc={card.wc}
        revealed={revealed}
        kept={kept}
        roundLabel={info.name}
        number={`${s.idx + 1} / ${s.total}`}
        last={s.idx + 1 >= s.total}
        canFlip={canFlip && busy !== 'flip'}
        onFlip={() => onAction('flip')}
        backLabel={canFlip ? 'Tap to draw' : `${names[asker]} is drawing`}
      />

      <div className="controls">
        {/* Always rendered (hidden while face-down) so revealing never shifts the layout. */}
        <div className="row" style={revealed ? undefined : { visibility: 'hidden' }} aria-hidden={!revealed}>
          <button className="btn btn-ghost" aria-pressed={kept} disabled={!revealed || busy === 'keep'} onClick={() => onAction('keep')}>
            <span aria-hidden="true">{kept ? '★' : '☆'}</span> {kept ? 'Kept' : 'Keep'}
          </button>
          {(showPass || !revealed) && (
            <button
              className="btn btn-ghost"
              disabled={!revealed || busy === 'pass' || (!card.wc && passesLeft <= 0)}
              onClick={() => onAction('pass')}
            >
              {card.wc ? 'Skip' : `Pass (${passesLeft} left)`}
            </button>
          )}
        </div>
        <button className="btn btn-primary" disabled={primary.disabled || busy === primary.action} onClick={() => onAction(primary.action)}>
          {primary.label}
        </button>
        <p className="passes-note">
          Passes left · {names[0]}: {s.passes[0]} · {names[1]}: {s.passes[1]}
        </p>
        <button className="link-btn leave" onClick={onLeave}>
          Leave game
        </button>
      </div>
    </div>
  );
}

type CardStageProps = {
  text: string;
  wc: boolean;
  revealed: boolean;
  kept: boolean;
  roundLabel: string;
  number: string;
  last: boolean;
  canFlip: boolean;
  onFlip: () => void;
  backLabel: string;
};

function CardStage(p: CardStageProps) {
  const sizeClass = p.text.length > 150 ? 'xlong' : p.text.length > 85 ? 'long' : '';
  const faces = (
    <>
      <span className="face face-back" aria-hidden={p.revealed}>
        <span className="back-mark">
          Not really
          <br />
          strangers
        </span>
        <span className="back-sub">{p.backLabel}</span>
      </span>
      <span className="face face-front" aria-hidden={!p.revealed}>
        <span className="meta">
          <span>{p.roundLabel}</span>
          {p.wc && <span className="pill">Wildcard</span>}
        </span>
        <span className={`card-text ${sizeClass}`}>
          <span>{p.revealed ? p.text : ''}</span>
        </span>
        <span className="foot">
          <span>{p.number}</span>
          {p.kept && (
            <span className="kept-star" aria-label="Kept">
              ★
            </span>
          )}
        </span>
      </span>
    </>
  );
  return (
    <div className="stage">
      <div className={`card-wrap${p.last ? ' last' : ''}`}>
        {p.canFlip ? (
          <button className="card" onClick={p.onFlip} aria-label={p.wc ? 'Reveal the wildcard' : 'Draw the card'}>
            {faces}
          </button>
        ) : (
          <div className={`card${p.revealed ? ' flipped' : ''}`} role="group" aria-label={p.revealed ? 'Card' : 'Face-down card'}>
            {faces}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- Breath ---------- */

function Breath({ s, busy, onAction, status, onLeave }: Props) {
  const nextRound = nextStage(s.round, s.rounds) ?? CLOSING_ROUND;
  const nextIsClosing = nextRound === CLOSING_ROUND;
  const next = roundInfo(nextRound, s.rounds);
  return (
    <div className="center-screen">
      {status}
      <div className="stack-lg" style={{ textAlign: 'center' }}>
        <p className="eyebrow">{roundInfo(s.round).name} complete</p>
        <h1 className="title-sm">Take a breath</h1>
        <div className="breath-circle" aria-hidden="true" />
        <p className="lede">Breathe in, breathe out. Stretch, grab some water, and check in with each other before you go on.</p>
      </div>
      <div className="stack">
        <button className="btn btn-primary" disabled={busy === 'nextRound'} onClick={() => onAction('nextRound')}>
          {nextIsClosing ? 'Continue to the closing' : `Continue to ${next.name}`}
        </button>
        <button className="link-btn leave" onClick={onLeave}>
          Leave game
        </button>
      </div>
    </div>
  );
}

/* ---------- End ---------- */

function EndScreen({ s, busy, onPlayAgain, onLeave, names }: Props & { names: readonly [string, string] }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  const copy = async () => {
    const text = [`Not Really Strangers · ${names[0]} & ${names[1]}`, '', ...s.kept.map((k) => `★ ${k}`)].join('\n');
    setCopied((await copyText(text)) ? 'ok' : 'fail');
  };
  return (
    <div className="center-screen">
      <div className="stack-lg">
        <p className="eyebrow">
          {names[0]} &amp; {names[1]}
        </p>
        <h1 className="title">Not really strangers anymore</h1>
        <p className="lede">Thank you for showing up for each other.</p>
      </div>
      <section className="stack" aria-labelledby="kept-h">
        <h2 id="kept-h" className="eyebrow">
          Kept cards ({s.kept.length})
        </h2>
        {s.kept.length ? (
          <ul className="kept-list">
            {s.kept.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No kept cards this time. Tap ★ Keep on a card to save it for the end.</p>
        )}
      </section>
      <div className="stack">
        <button className="btn btn-primary" disabled={busy === 'rematch'} onClick={onPlayAgain}>
          Play again
        </button>
        {s.kept.length > 0 && (
          <button className="btn btn-secondary" onClick={copy}>
            {copied === 'ok' ? 'Copied!' : copied === 'fail' ? 'Couldn’t copy' : 'Copy kept cards'}
          </button>
        )}
        <span className="sr-only" aria-live="polite">
          {copied === 'ok' ? 'Kept cards copied to clipboard' : ''}
        </span>
        <button className="link-btn leave" onClick={onLeave}>
          Back to start
        </button>
      </div>
    </div>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/* ---------- Announcements for screen readers ---------- */

function useAnnouncer(s: PublicState, names: readonly [string, string]): string {
  const prev = useRef<PublicState | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!p) return;
    let m = '';
    if (s.phase !== p.phase || s.round !== p.round) {
      if (s.phase === 'roundIntro') m = `${roundInfo(s.round, s.rounds).name}. ${roundInfo(s.round, s.rounds).label}.`;
      else if (s.phase === 'card') m = cardTurn(s, names);
      else if (s.phase === 'roundEnd') m = 'Round complete. Take a breath.';
      else if (s.phase === 'ended') m = 'Game over. Not really strangers anymore.';
    } else if (s.phase === 'card') {
      if (s.idx !== p.idx) m = cardTurn(s, names);
      else if (s.cardState === 'revealed' && p.cardState !== 'revealed') m = `Card revealed: ${s.card?.t ?? ''}`;
      else if (s.answererDone && !p.answererDone) m = `${names[1 - s.turn]} is done answering.`;
      else if (s.kept.length !== p.kept.length) m = s.kept.length > p.kept.length ? 'Card kept.' : 'Card un-kept.';
    }
    if (m) setMsg(m);
  }, [s, names]);
  return msg;
}

function cardTurn(s: PublicState, names: readonly [string, string]): string {
  if (s.card?.wc) return 'Wildcard, for both of you.';
  return `${names[s.turn]}’s turn to ask.`;
}

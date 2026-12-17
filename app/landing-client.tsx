'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CODE_ALPHABET, normalizeCode } from '@/lib/names';
import { LOCAL_GAME_KEY, lsGet } from '@/lib/client/storage';

export function JoinByCode() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = normalizeCode(code);
    if (!c) return setError('Codes are 6 letters and numbers.');
    router.push(`/r/${c}`);
  };
  return (
    <form onSubmit={submit} className="stack" noValidate>
      <div className="join-row">
        <label htmlFor="code" className="sr-only">
          Room code
        </label>
        <input
          id="code"
          className="input input-code"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={6}
          placeholder="ABC234"
          value={code}
          aria-invalid={!!error}
          aria-describedby={error ? 'code-err' : undefined}
          onChange={(e) => {
            setError('');
            setCode(
              e.target.value
                .toUpperCase()
                .split('')
                .filter((ch) => CODE_ALPHABET.includes(ch))
                .join(''),
            );
          }}
        />
        <button className="btn btn-secondary" style={{ width: 'auto' }} type="submit">
          Join
        </button>
      </div>
      {error && (
        <p id="code-err" className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function ResumeLocal() {
  const [has, setHas] = useState(false);
  useEffect(() => {
    try {
      const raw = lsGet(LOCAL_GAME_KEY);
      const g = raw ? JSON.parse(raw) : null;
      setHas(!!g && g.phase && g.phase !== 'ended');
    } catch {
      setHas(false);
    }
  }, []);
  if (!has) return null;
  return (
    <Link href="/play" className="link-btn" style={{ alignSelf: 'center' }}>
      Resume your pass-the-phone game
    </Link>
  );
}

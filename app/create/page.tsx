'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { GameLength } from '@/content/questions';
import { Shell } from '@/components/Shell';
import { LengthPicker } from '@/components/LengthPicker';
import { RoundsPicker } from '@/components/RoundsPicker';
import { CustomToggle } from '@/components/CustomToggle';
import { api, ERROR_TEXT } from '@/lib/client/api';
import { lsGet, lsSet, NAME_KEY, setToken } from '@/lib/client/storage';

export default function CreatePage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [length, setLength] = useState<GameLength>('standard');
  const [rounds, setRounds] = useState<number[]>([0, 1, 2]);
  const [custom, setCustom] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setName(lsGet(NAME_KEY) ?? ''), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError(ERROR_TEXT.invalid_name);
    setBusy(true);
    setError('');
    const r = await api<{ code: string; token: string }>('/api/rooms', { body: { name, length, rounds, custom } });
    if (!r.ok) {
      setBusy(false);
      return setError(ERROR_TEXT[r.error] ?? ERROR_TEXT.server_error);
    }
    setToken(r.code, r.token);
    lsSet(NAME_KEY, name.trim());
    router.push(`/r/${r.code}`);
  };

  return (
    <Shell>
      <form className="center-screen" onSubmit={submit} noValidate>
        <div className="stack">
          <p className="eyebrow">New room</p>
          <h1 className="title-sm">Set up your game</h1>
        </div>
        <div className="stack-lg">
          <div className="field">
            <label htmlFor="name">Your name</label>
            <input
              id="name"
              className="input"
              autoComplete="given-name"
              maxLength={20}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? 'create-err' : undefined}
            />
          </div>
          <RoundsPicker value={rounds} onChange={setRounds} />
          <LengthPicker value={length} onChange={setLength} rounds={rounds.length} />
          <CustomToggle value={custom} onChange={setCustom} />
        </div>
        {error && (
          <p id="create-err" className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create room'}
        </button>
      </form>
    </Shell>
  );
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { publishableKey, serviceHeaders, serviceKey, supabaseUrl } from '@/lib/server/env';

const clear = () => {
  for (const k of Object.keys(process.env)) if (k.includes('SUPABASE')) vi.stubEnv(k, '');
};

afterEach(() => vi.unstubAllEnvs());

describe('env lookup', () => {
  it('reads the standard names', () => {
    clear();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://a.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'eyJ.legacy');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'eyJ.anon');
    expect([supabaseUrl(), serviceKey(), publishableKey()]).toEqual(['https://a.supabase.co', 'eyJ.legacy', 'eyJ.anon']);
  });

  it('prefers the new key names', () => {
    clear();
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'eyJ.legacy');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_x');
    expect(serviceKey()).toBe('sb_secret_x');
  });

  it('finds prefixed names added by Vercel integrations', () => {
    clear();
    vi.stubEnv('STORAGE_SUPABASE_URL', 'https://b.supabase.co');
    vi.stubEnv('STORAGE_SUPABASE_SECRET_KEY', 'sb_secret_y');
    vi.stubEnv('STORAGE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_z');
    expect([supabaseUrl(), serviceKey(), publishableKey()]).toEqual(['https://b.supabase.co', 'sb_secret_y', 'sb_publishable_z']);
  });

  it('returns undefined when nothing is set', () => {
    clear();
    expect([supabaseUrl(), serviceKey(), publishableKey()]).toEqual([undefined, undefined, undefined]);
  });

  it('sends new secret keys only as apikey', () => {
    expect(serviceHeaders('sb_secret_x')).toEqual({ apikey: 'sb_secret_x' });
    expect(serviceHeaders('eyJabc')).toEqual({ apikey: 'eyJabc', Authorization: 'Bearer eyJabc' });
  });
});

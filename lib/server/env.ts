import 'server-only';

/**
 * Supabase settings for the server.
 *
 * Accepts the classic names and the newer ones (legacy anon/service_role JWTs or
 * sb_publishable_/sb_secret_ keys), and also any prefixed variant such as
 * STORAGE_SUPABASE_URL, which Vercel's "Connect Project" dialog can add.
 */
function findEnv(exact: string[], suffixes: string[]): string | undefined {
  for (const name of exact) {
    const v = process.env[name];
    if (v) return v;
  }
  const names = Object.keys(process.env).sort();
  for (const suffix of suffixes) {
    const hit = names.find((n) => n.endsWith(`_${suffix}`) && process.env[n]);
    if (hit) return process.env[hit];
  }
  return undefined;
}

export function supabaseUrl(): string | undefined {
  return findEnv(['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL'], ['SUPABASE_URL']);
}

export function serviceKey(): string | undefined {
  return findEnv(['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'], ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY']);
}

/** Safe to send to browsers. */
export function publishableKey(): string | undefined {
  return findEnv(
    ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY'],
    ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY'],
  );
}

/**
 * Headers for calling Supabase APIs with the server key. New `sb_secret_` keys are not
 * JWTs and belong only in `apikey`; legacy service_role JWTs also go in Authorization.
 */
export function serviceHeaders(key: string): Record<string, string> {
  return key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
}

import 'server-only';

/**
 * Supabase settings for the server. Accepts both the classic names and the newer
 * ones, so it works whether the keys are legacy JWTs (anon / service_role) or the
 * new format (sb_publishable_... / sb_secret_...), and whatever the Vercel
 * integration happens to set.
 */
export function supabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || undefined;
}

export function serviceKey(): string | undefined {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || undefined;
}

/**
 * Headers for calling Supabase APIs with the server key. New `sb_secret_` keys are not
 * JWTs and belong only in `apikey`; legacy service_role JWTs also go in Authorization.
 */
export function serviceHeaders(key: string): Record<string, string> {
  return key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
}

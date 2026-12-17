/** localStorage helpers. Every access is guarded: private mode or full storage must never break the game. */

const TOKEN_KEY = (code: string) => `nrs:token:${code}`;
export const LOCAL_GAME_KEY = 'nrs:local:v1';
export const NAME_KEY = 'nrs:name';

export function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function lsSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}
export function lsDel(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export const getToken = (code: string) => lsGet(TOKEN_KEY(code));
export const setToken = (code: string, token: string) => lsSet(TOKEN_KEY(code), token);

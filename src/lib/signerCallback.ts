import { normalizeToPubkey } from 'applesauce-core/helpers';

// Logging in from a web page (and the PWA) with Amber, the NIP-55 way for web apps (zapa, feat-phone-inline
// §P21): the page opens a `nostrsigner:` link carrying a callback address; Amber asks for approval on the phone
// and then opens the callback with the public key appended. No relay, no clipboard. Pure, so it is tested
// without a browser; accounts.ts does the navigating.
//
// The callback is only taken while a login started on this device is waiting, and only with that login's
// one-time nonce (audit 2026-12-12 M2): otherwise any link carrying `?madstr-signer=<someone's key>` would
// replace the saved login.

/** The query parameter the answer comes back in. Amber appends the key to the callback, so it goes last. */
export const CALLBACK_PARAM = 'madstr-signer';
/** The query parameter carrying the started login's nonce. */
export const STATE_PARAM = 'madstr-state';
/** The started login (nonce, where the page was, when), kept while the page is away at the signer. */
export const RETURN_KEY = 'madstr:signer-return';
/** How long a started login waits for its answer (planning.md, audit 2026-12-12). */
export const PENDING_MS = 10 * 60_000;

export interface PendingLogin {
  nonce: string;
  route: string;
  at: number;
}

const HEX64 = /^[0-9a-f]{64}$/;
const NONCE = /^[0-9a-f]{32}$/;
const MAX_ANSWER = 200;

/** 16 random bytes as hex: the nonce of one login. */
export function nonceFrom(bytes: Uint8Array): string {
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** The `nostrsigner:` link that asks for the public key and comes back to `page` (origin + path, no hash). */
export function loginLink(page: string, nonce: string): string {
  const callback = `${page}?${STATE_PARAM}=${nonce}&${CALLBACK_PARAM}=`;
  return `nostrsigner:?compressionType=none&returnType=signature&type=get_public_key&callbackUrl=${encodeURIComponent(callback)}`;
}

/** The started login as it is stored. */
export function storePending(pending: PendingLogin): string {
  return JSON.stringify(pending);
}

/** A stored started login, or null when there is none or it is not one. */
export function parsePending(raw: string | null): PendingLogin | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PendingLogin> | null;
    if (!v || typeof v.nonce !== 'string' || !NONCE.test(v.nonce) || typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
    return { nonce: v.nonce, route: safeReturn(typeof v.route === 'string' ? v.route : null), at: v.at };
  } catch {
    return null;
  }
}

/** Does the address carry a signer answer at all (so it should be tidied away)? */
export function hasAnswer(search: string): boolean {
  try {
    const q = new URLSearchParams(search);
    return q.has(CALLBACK_PARAM) || q.has(STATE_PARAM);
  } catch {
    return false;
  }
}

/** The public key (hex) in a callback's query string, or null when it does not answer the login `pending`
 *  started (none waiting, too old, another nonce) or it is not a key. The answer is untrusted: an npub or
 *  64 hex characters only, clipped first. */
export function readAnswer(search: string, pending: PendingLogin | null, now: number): string | null {
  if (!pending || now - pending.at > PENDING_MS || pending.at - now > 60_000) return null;
  let raw: string | null;
  try {
    const q = new URLSearchParams(search);
    if (q.get(STATE_PARAM) !== pending.nonce) return null;
    raw = q.get(CALLBACK_PARAM);
  } catch {
    return null;
  }
  if (!raw) return null;
  const value = raw.trim().slice(0, MAX_ANSWER);
  if (HEX64.test(value)) return value;
  if (!value.startsWith('npub1')) return null;
  try {
    const hex = normalizeToPubkey(value);
    return hex && HEX64.test(hex) ? hex : null;
  } catch {
    return null;
  }
}

/** A saved return route: a hash like `#/people/follow`, nothing else. */
export function safeReturn(saved: string | null): string {
  return saved && /^#\/[A-Za-z0-9/_-]{0,100}$/.test(saved) ? saved : '#/';
}

/**
 * Which browser may verify an email address just by opening its link.
 *
 * The verification page used to verify the moment it loaded, so anything that
 * loaded it verified the account: the person, or a mail gateway that opens
 * every link in a sandboxed browser before the person has seen the message.
 * That gateway then held a signed-in session for an account nobody had
 * confirmed, and the welcome email — and anything else hung on "verified" —
 * went out for it.
 *
 * So opening the link is the whole action in one place only: the browser the
 * signup was made in. When the signup form is sent, this browser makes a
 * random marker for that one link, keeps a copy, and sends it with the signup;
 * the server puts it inside the link. The verification page verifies on load
 * only when the link's marker is one this browser is holding. Anywhere else —
 * another device, a mail app's own browser, a gateway — a missing, expired or
 * different marker means the page waits for someone to press Verify email.
 *
 * The marker is not a secret and not a credential: whoever has the link has
 * it. What a gateway does not have is this browser's copy.
 *
 * It is random and names nobody. What is kept is the marker and the time it
 * was made — no address, no account, nothing about how the person arrived.
 */

/** Where this browser's markers are kept. */
export const SIGNUP_MARKERS_KEY = 'homecast-signup-markers';

/**
 * How long a marker lets its link verify on load. Short: nearly everyone who
 * verifies in the same browser does it within minutes, and after this the
 * only cost is one press.
 */
export const SIGNUP_MARKER_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * How many are kept at once. Two signups side by side each keep their own;
 * a browser that has made more than this has only lost a convenience on the
 * oldest.
 */
export const SIGNUP_MARKERS_KEPT = 5;

interface Kept { id: string; at: number }

/** What the server accepts as a marker: see `clean_verify_marker`. */
const MARKER = /^[A-Za-z0-9_-]{16,64}$/;

function read(now: number): Kept[] {
  try {
    const raw = window.localStorage.getItem(SIGNUP_MARKERS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is Kept => {
      const { id, at } = (entry ?? {}) as { id?: unknown; at?: unknown };
      return typeof id === 'string' && MARKER.test(id)
        && typeof at === 'number' && at <= now && now - at <= SIGNUP_MARKER_MAX_AGE_MS;
    });
  } catch {
    return [];
  }
}

function write(kept: Kept[]): void {
  try {
    if (kept.length === 0) window.localStorage.removeItem(SIGNUP_MARKERS_KEY);
    else window.localStorage.setItem(SIGNUP_MARKERS_KEY, JSON.stringify(kept));
  } catch { /* full or blocked: the link will ask for a press, which is safe */ }
}

function random(): string | null {
  try {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    // No source of randomness: no marker. A guessable one would be worse.
    return null;
  }
}

/**
 * Make a marker for the verification link about to be asked for, keep it, and
 * return it to send with the request. Null when one cannot be made or kept,
 * in which case the link simply asks for a press.
 */
export function newSignupMarker(now = Date.now()): string | null {
  if (typeof window === 'undefined') return null;
  const id = random();
  if (!id) return null;
  const kept = [...read(now), { id, at: now }].slice(-SIGNUP_MARKERS_KEPT);
  write(kept);
  // Kept, or not at all: a marker this browser does not hold vouches for nothing.
  return read(now).some(entry => entry.id === id) ? id : null;
}

/** Whether a link's marker is one this browser made, and recently enough. */
export function signupMarkerHeld(marker: string | null | undefined, now = Date.now()): boolean {
  if (typeof window === 'undefined' || !marker || !MARKER.test(marker)) return false;
  return read(now).some(entry => entry.id === marker);
}

/** Let go of a marker: its link has been used, or the request it was for failed. */
export function dropSignupMarker(marker: string | null | undefined, now = Date.now()): void {
  if (typeof window === 'undefined' || !marker) return;
  write(read(now).filter(entry => entry.id !== marker));
}

/** What a verification link says about itself, read without trusting it. */
export interface VerifyLink {
  /** The address it verifies, to show before a press. */
  email: string | null;
  /** When it stops working, in milliseconds. */
  expiresAt: number | null;
  /** The marker of the browser that asked for it. */
  marker: string | null;
}

/**
 * Read a verification link's own contents, or null when it cannot be read.
 *
 * The link is a signed token and this does not check the signature — only the
 * server can. Nothing here grants anything: it decides what the page shows
 * and whether it waits for a press, and the server still judges the link when
 * it is sent. A link that cannot be read is shown the press, not refused.
 */
export function readVerifyLink(token: string | null | undefined): VerifyLink | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '='));
    const json = new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
    const claims: unknown = JSON.parse(json);
    if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return null;
    const { email, exp, vm } = claims as { email?: unknown; exp?: unknown; vm?: unknown };
    return {
      email: typeof email === 'string' && email ? email : null,
      expiresAt: typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null,
      marker: typeof vm === 'string' && MARKER.test(vm) ? vm : null,
    };
  } catch {
    return null;
  }
}

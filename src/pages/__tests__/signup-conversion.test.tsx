// @vitest-environment jsdom
//
// What signup sends besides the account, and only to a server that takes it:
// this browser's random marker for the verification link, and — for an
// account made from an advert, with consent — the advert's reference. With a
// server that takes neither, signup is exactly what it always was.
//
// Every name, address, password and reference here is made up.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  GET_IS_WAITLIST_MODE, GET_SIGNUP_SUPPORT,
} from '@/lib/graphql/queries';
import {
  RESEND_VERIFICATION_EMAIL, RESEND_VERIFICATION_EMAIL_EXTENDED,
} from '@/lib/graphql/mutations';
import { SIGNUP_MARKERS_KEY, signupMarkerHeld } from '@/lib/signup-verification';

window.matchMedia = window.matchMedia || (((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {},
  addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia);

// jsdom has none, and the password field's requirements list measures itself.
globalThis.ResizeObserver = globalThis.ResizeObserver || (class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver);

/**
 * A storage of this file's own. The suite's files run side by side, and where
 * they share one real store a neighbour's `clear()` lands in the middle of a
 * test here.
 */
function memoryStorage(): Storage {
  const held = new Map<string, string>();
  return {
    getItem: (key: string) => (held.has(key) ? held.get(key)! : null),
    setItem: (key: string, value: string) => { held.set(key, String(value)); },
    removeItem: (key: string) => { held.delete(key); },
    clear: () => { held.clear(); },
    key: (index: number) => [...held.keys()][index] ?? null,
    get length() { return held.size; },
  } as Storage;
}

const CLICK = 'gAAAAABsynthetic_click-ref.0123456789';
const SOMEONE = { email: 'test.person@example.invalid', name: 'Test Person', password: 'Synthetic-Passw0rd!' };

const signup = vi.fn();
const resend = vi.fn(async () => ({}));
const resendExtended = vi.fn(async (_options: { variables: Record<string, unknown> }) => ({}));
const adClickRef = vi.fn<() => string | null>(() => null);
const forgetAdClick = vi.fn();
/** What the server says it takes: a marker and a reference, a marker only, or it has no such fields. */
let server: { signupMarker: boolean; adConversions: boolean } | 'unknown fields' = { signupMarker: true, adConversions: true };

vi.mock('@/lib/config', () => ({ isCommunity: false, config: { version: 'test', isStaging: false } }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ signup, isAuthenticated: false, isLoading: false }),
}));
vi.mock('@apollo/client/react', () => ({
  useMutation: (document: unknown) => [
    document === RESEND_VERIFICATION_EMAIL_EXTENDED ? resendExtended
      : document === RESEND_VERIFICATION_EMAIL ? resend : vi.fn(),
  ],
  useQuery: (document: unknown) => {
    if (document === GET_IS_WAITLIST_MODE) return { data: { isWaitlistMode: false } };
    if (document === GET_SIGNUP_SUPPORT) {
      return server === 'unknown fields'
        ? { data: undefined, error: new Error('Cannot query field "signupMarker" on type "Query".') }
        : { data: server };
    }
    return { data: undefined };
  },
}));
vi.mock('@/lib/ad-click', () => ({
  adClickRef: () => adClickRef(),
  forgetAdClick: () => forgetAdClick(),
}));

import Signup from '../Signup';

async function fillAndSubmit(password = SOMEONE.password) {
  render(<MemoryRouter initialEntries={['/signup']}><Signup /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: SOMEONE.email } });
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: SOMEONE.name } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  // The submit is answered asynchronously: let the page settle on the answer.
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Create account' })); });
}

beforeEach(() => {
  signup.mockReset();
  signup.mockResolvedValue({ success: true, message: 'Please check your email to verify your account.' });
  resend.mockClear();
  resendExtended.mockClear();
  vi.stubGlobal('localStorage', memoryStorage());
  adClickRef.mockReset();
  adClickRef.mockReturnValue(null);
  forgetAdClick.mockReset();
  server = { signupMarker: true, adConversions: true };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const MARKER = /^[0-9a-f]{32}$/;
/** The fourth thing the page hands to signup. */
const extra = () => signup.mock.calls[0][3] as { verifyMarker?: string; adClickRef?: string } | undefined;

describe('the marker for the verification link', () => {
  it('is made at signup, sent with the account, and kept by this browser', async () => {
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByText('Check your email')).toBeTruthy());
    expect(signup).toHaveBeenCalledTimes(1);
    expect(signup.mock.calls[0].slice(0, 3)).toEqual([SOMEONE.email, SOMEONE.password, SOMEONE.name]);
    expect(extra()!.verifyMarker).toMatch(MARKER);
    expect(signupMarkerHeld(extra()!.verifyMarker)).toBe(true);
  });

  it('holds nothing about the person or how they arrived', async () => {
    adClickRef.mockReturnValue(CLICK);
    await fillAndSubmit();
    const kept = localStorage.getItem(SIGNUP_MARKERS_KEY)!;
    for (const secret of [SOMEONE.email, 'example.invalid', SOMEONE.name, 'Test', SOMEONE.password, CLICK]) {
      expect(kept).not.toContain(secret);
    }
    expect(Object.keys(JSON.parse(kept)[0]).sort()).toEqual(['at', 'id']);
  });

  it('is let go when the server refuses the account', async () => {
    signup.mockResolvedValue({ success: false, error: 'An account with this email already exists' });
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByText('An account with this email already exists')).toBeTruthy());
    expect(signupMarkerHeld(extra()!.verifyMarker)).toBe(false);
    expect(localStorage.getItem(SIGNUP_MARKERS_KEY)).toBeNull();
  });

  it('is new for a second link, and the first link keeps its own', async () => {
    await fillAndSubmit();
    const first = extra()!.verifyMarker!;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Resend/i })); });
    expect(resendExtended).toHaveBeenCalledTimes(1);
    const sent = resendExtended.mock.calls[0][0].variables;
    expect(sent.email).toBe(SOMEONE.email);
    expect(sent.verifyMarker).toMatch(MARKER);
    expect(sent.verifyMarker).not.toBe(first);
    expect(sent.adClickRef).toBeUndefined();
    expect(signupMarkerHeld(first)).toBe(true);
    expect(signupMarkerHeld(sent.verifyMarker as string)).toBe(true);
    expect(resend).not.toHaveBeenCalled();
  });

  it('is never made for a form that does not pass', async () => {
    await fillAndSubmit('short');
    await waitFor(() => expect(screen.getByText(/^Password must contain/)).toBeTruthy());
    expect(signup).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGNUP_MARKERS_KEY)).toBeNull();
  });
});

describe('signing up after arriving from an advert', () => {
  it('sends the advert\'s reference with the account, and then lets go of it', async () => {
    adClickRef.mockReturnValue(CLICK);
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByText('Check your email')).toBeTruthy());
    expect(extra()!.adClickRef).toBe(CLICK);
    expect(forgetAdClick).toHaveBeenCalledTimes(1);
  });

  it('sends a second verification link with the same reference', async () => {
    adClickRef.mockReturnValue(CLICK);
    await fillAndSubmit();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Resend/i })); });
    expect(resendExtended.mock.calls[0][0].variables.adClickRef).toBe(CLICK);
  });

  it('keeps the reference when the server refuses the account', async () => {
    adClickRef.mockReturnValue(CLICK);
    signup.mockResolvedValue({ success: false, error: 'An account with this email already exists' });
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByText('An account with this email already exists')).toBeTruthy());
    expect(forgetAdClick).not.toHaveBeenCalled();
  });

  it('sends no reference when no advert was involved, or advertising was not accepted', async () => {
    // lib/ad-click answers null for both: it gives out a reference only with consent.
    await fillAndSubmit();
    expect(extra()!.adClickRef).toBeUndefined();
    expect(forgetAdClick).not.toHaveBeenCalled();
  });

  it('sends none to a server that has conversions switched off, and does not even read it', async () => {
    server = { signupMarker: true, adConversions: false };
    adClickRef.mockReturnValue(CLICK);
    await fillAndSubmit();
    expect(extra()!.adClickRef).toBeUndefined();
    expect(extra()!.verifyMarker).toMatch(MARKER);
    expect(adClickRef).not.toHaveBeenCalled();
    expect(forgetAdClick).not.toHaveBeenCalled();
  });
});

describe('signing up with a server that takes neither', () => {
  it('is the same signup as ever, and the same resend', async () => {
    // The web app shipped ahead of the server: an argument that server does
    // not know would fail the whole signup.
    server = 'unknown fields';
    adClickRef.mockReturnValue(CLICK);
    await fillAndSubmit();
    await waitFor(() => expect(screen.getByText('Check your email')).toBeTruthy());
    expect(signup).toHaveBeenCalledWith(SOMEONE.email, SOMEONE.password, SOMEONE.name, undefined);
    expect(localStorage.getItem(SIGNUP_MARKERS_KEY)).toBeNull();
    expect(adClickRef).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Resend/i })); });
    expect(resend).toHaveBeenCalledWith({ variables: { email: SOMEONE.email } });
    expect(resendExtended).not.toHaveBeenCalled();
  });
});

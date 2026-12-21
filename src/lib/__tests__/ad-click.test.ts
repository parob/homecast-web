// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AD_CLICK_KEY, AD_CLICK_MAX_AGE_MS, ADS_CONSENT_KEY, __landAt, adClickAllowed, adClickFromSearch, adClickRef,
  forgetAdClick, keepAdClick, type AdClickEnv,
} from '../ad-click';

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

/** A made-up reference, in the shape OpenAI's look. */
const CLICK = 'gAAAAABsynthetic_click-ref.0123456789';
const OTHER = 'gAAAAABanother_synthetic-ref';

/** The website, in a browser, with advertising accepted: the one place a reference may be kept. */
const website: AdClickEnv = {
  hostname: 'homecast.cloud', adsConsent: 'granted', nativeShell: false, community: false, demo: false, share: false,
};
const undecided: AdClickEnv = { ...website, adsConsent: null };
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  __landAt('');
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('reading the reference off an advert\'s link', () => {
  it('takes the one oppref, exactly as written', () => {
    expect(adClickFromSearch(`?oppref=${CLICK}`)).toBe(CLICK);
    expect(adClickFromSearch(`?utm_source=chatgpt&oppref=${CLICK}&plan=standard`)).toBe(CLICK);
    expect(adClickFromSearch('?oppref=a%3Db')).toBe('a=b');
  });

  it.each([
    ['there is none', '?plan=standard'],
    ['the address has no query', ''],
    ['it is blank', '?oppref='],
    ['there are two', `?oppref=${CLICK}&oppref=${OTHER}`],
    ['it has a space in it', '?oppref=two%20words'],
    ['it has a line break in it', '?oppref=a%0Ab'],
    ['it is not plain characters', '?oppref=caf%C3%A9'],
    ['it is far too long', `?oppref=${'x'.repeat(1025)}`],
  ])('takes nothing when %s', (_why, search) => {
    expect(adClickFromSearch(search)).toBeNull();
  });
});

describe('where a reference may be kept', () => {
  it('is the website, in a browser, once advertising has been accepted', () => {
    expect(adClickAllowed(website)).toBe(true);
    expect(adClickAllowed({ ...website, hostname: 'www.homecast.cloud' })).toBe(true);
  });

  it.each([
    ['nobody has answered the banner', { adsConsent: null }],
    ['the banner was rejected', { adsConsent: 'denied' }],
    ['it is one of the apps', { nativeShell: true }],
    ['it is a Community relay', { community: true }],
    ['it is the demo', { demo: true }],
    ['it is a share link', { share: true }],
    ['it is staging', { hostname: 'staging.homecast.cloud' }],
    ['it is a developer\'s machine', { hostname: 'localhost' }],
    ['it is another site of ours', { hostname: 'mqtt.homecast.cloud' }],
  ])('is nowhere when %s', (_why, change) => {
    expect(adClickAllowed({ ...website, ...change })).toBe(false);
  });
});

describe('keeping the reference until signup', () => {
  it('is not stored, or offered, before advertising is accepted', () => {
    __landAt(`?oppref=${CLICK}`);
    keepAdClick(undecided, NOW);
    expect(localStorage.getItem(AD_CLICK_KEY)).toBeNull();
    expect(adClickRef(undecided, NOW)).toBeNull();
  });

  it('is stored once advertising is accepted, with when it was', () => {
    __landAt(`?oppref=${CLICK}`);
    keepAdClick(website, NOW);
    expect(JSON.parse(localStorage.getItem(AD_CLICK_KEY)!)).toEqual({ ref: CLICK, at: NOW });
    expect(adClickRef(website, NOW)).toBe(CLICK);
  });

  it('holds nothing but the reference and the time', () => {
    __landAt(`?oppref=${CLICK}&utm_campaign=winter&email=test.person%40example.invalid`);
    keepAdClick(website, NOW);
    expect(Object.keys(JSON.parse(localStorage.getItem(AD_CLICK_KEY)!)).sort()).toEqual(['at', 'ref']);
    expect(localStorage.getItem(AD_CLICK_KEY)).not.toContain('example.invalid');
  });

  it('is still there on a later visit with no advert in the address', () => {
    __landAt(`?oppref=${CLICK}`);
    keepAdClick(website, NOW);
    __landAt('');
    expect(adClickRef(website, NOW + 3 * DAY)).toBe(CLICK);
  });

  it('gives way to a newer advert', () => {
    __landAt(`?oppref=${CLICK}`);
    keepAdClick(website, NOW);
    __landAt(`?oppref=${OTHER}`);
    expect(adClickRef(website, NOW + DAY)).toBe(OTHER);
    keepAdClick(website, NOW + DAY);
    expect(JSON.parse(localStorage.getItem(AD_CLICK_KEY)!)).toEqual({ ref: OTHER, at: NOW + DAY });
  });

  it('is removed after 30 days', () => {
    __landAt(`?oppref=${CLICK}`);
    keepAdClick(website, NOW);
    __landAt('');
    expect(adClickRef(website, NOW + AD_CLICK_MAX_AGE_MS)).toBe(CLICK);
    expect(adClickRef(website, NOW + AD_CLICK_MAX_AGE_MS + 1)).toBeNull();
    expect(localStorage.getItem(AD_CLICK_KEY)).toBeNull();
  });

  it('is not offered where a reference may not be kept, even if one is stored', () => {
    __landAt(`?oppref=${CLICK}`);
    keepAdClick(website, NOW);
    expect(adClickRef({ ...website, adsConsent: 'denied' }, NOW)).toBeNull();
    expect(adClickRef({ ...website, nativeShell: true }, NOW)).toBeNull();
  });

  it('is dropped whole when what is stored is not a reference', () => {
    for (const bad of ['not json', '{"ref":"two words","at":1}', '{"ref":7,"at":1}', `{"ref":"${CLICK}"}`, `{"ref":"${CLICK}","at":${NOW + DAY}}`]) {
      localStorage.setItem(AD_CLICK_KEY, bad);
      expect(adClickRef(website, NOW)).toBeNull();
    }
  });

  it('is forgotten on request, from memory and from storage', () => {
    __landAt(`?oppref=${CLICK}`);
    keepAdClick(website, NOW);
    forgetAdClick();
    expect(localStorage.getItem(AD_CLICK_KEY)).toBeNull();
    expect(adClickRef(website, NOW)).toBeNull();
  });

  it('reads consent from the one key the banner writes', () => {
    // Real storage, on a test page that is not the website: the older
    // analytics consent is not this consent, and consent alone is not enough.
    __landAt(`?oppref=${CLICK}`);
    localStorage.setItem('cookie-consent', 'granted');
    keepAdClick();
    expect(localStorage.getItem(AD_CLICK_KEY)).toBeNull();
    localStorage.setItem(ADS_CONSENT_KEY, 'granted');
    keepAdClick(); // localhost
    expect(localStorage.getItem(AD_CLICK_KEY)).toBeNull();
    expect(adClickRef()).toBeNull();
  });
});

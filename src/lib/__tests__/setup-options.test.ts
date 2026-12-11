import { describe, it, expect } from 'vitest';
import { setupOptions } from '../setup-options';

const ids = (flags: Parameters<typeof setupOptions>[0]) => setupOptions(flags).map(o => o.id);
const byId = (flags: Parameters<typeof setupOptions>[0], id: string) =>
  setupOptions(flags).find(o => o.id === id)!;

describe('setupOptions', () => {
  it('leads with the hub anywhere that is not a Mac', () => {
    expect(ids({ onMac: false, isInMacApp: false })).toEqual(['hub', 'mac', 'invitation']);
  });

  it('leads with the Mac on a Mac', () => {
    expect(ids({ onMac: true, isInMacApp: false })).toEqual(['mac', 'hub', 'invitation']);
    expect(ids({ onMac: true, isInMacApp: true })).toEqual(['mac', 'hub', 'invitation']);
  });

  it('always offers all three, whatever the account', () => {
    for (const flags of [
      { onMac: false, isInMacApp: false, accountType: 'cloud', hasHomes: true, canAddInSettings: true },
      { onMac: true, isInMacApp: true, accountType: 'standard' },
      { onMac: false, isInMacApp: false, cloudSignupsAvailable: false },
    ]) {
      expect(ids(flags).slice().sort()).toEqual(['hub', 'invitation', 'mac']);
    }
  });

  it('offers the demo home last, as a highlighted fourth answer, only when asked to', () => {
    expect(ids({ onMac: false, isInMacApp: false, offerDemo: true })).toEqual(['hub', 'mac', 'invitation', 'demo']);
    expect(ids({ onMac: true, isInMacApp: false, offerDemo: true })).toEqual(['mac', 'hub', 'invitation', 'demo']);
    expect(ids({ onMac: false, isInMacApp: false })).not.toContain('demo');
    const demo = byId({ onMac: false, isInMacApp: false, offerDemo: true }, 'demo');
    expect(demo.title).toBe('None of these yet');
    expect(demo.detail).toBe('Look around a demo home first.');
    expect(demo.highlight).toBe(true);
    for (const option of setupOptions({ onMac: false, isInMacApp: false, offerDemo: true })) {
      if (option.id !== 'demo') expect(option.highlight, option.id).toBeFalsy();
    }
  });

  it('says each answer in a few words', () => {
    const flags = { onMac: false, isInMacApp: false };
    expect(byId(flags, 'hub').detail).toBe('We connect your home for you.');
    expect(byId(flags, 'mac').detail).toBe('Free. Leave it switched on.');
    expect(byId(flags, 'invitation').detail).toBe("Join someone's home.");
  });

  it('does not call the Mac free to an account with nothing left to buy', () => {
    for (const accountType of ['standard', 'cloud', 'managed']) {
      expect(byId({ onMac: false, isInMacApp: false, accountType }, 'mac').detail, accountType).toBe('Leave it switched on.');
    }
  });

  it('names the Mac in front of you inside the Mac app', () => {
    expect(byId({ onMac: true, isInMacApp: true }, 'mac').title).toBe('This Mac');
    expect(byId({ onMac: true, isInMacApp: false }, 'mac').title).toBe('A Mac');
  });

  it('carries no price on any answer', () => {
    for (const flags of [
      { onMac: false, isInMacApp: false },
      { onMac: true, isInMacApp: true },
      { onMac: false, isInMacApp: false, accountType: 'standard' },
      { onMac: false, isInMacApp: false, accountType: 'cloud', hasHomes: true, canAddInSettings: true },
      { onMac: false, isInMacApp: false, hasHomes: true, canAddInSettings: true },
    ]) {
      for (const option of setupOptions(flags)) {
        const text = `${option.title} ${option.detail} ${option.planNote ?? ''}`;
        expect(text, JSON.stringify(flags)).not.toMatch(/[$£€]|\/mo/);
      }
    }
  });

  it('tells a paying account that either relay is included', () => {
    // The one paid plan covers both, whichever of its two stored values an
    // account has — the two must read identically, as the name people see: Cloud.
    for (const accountType of ['standard', 'cloud']) {
      const options = setupOptions({ onMac: false, isInMacApp: false, accountType });
      expect(options.find(o => o.id === 'mac')!.planNote, accountType).toBe('Included in your Cloud plan');
      expect(options.find(o => o.id === 'hub')!.planNote, accountType).toBe('Included in your Cloud plan');
      expect(options.find(o => o.id === 'invitation')!.planNote, accountType).toBeUndefined();
    }
    for (const option of setupOptions({ onMac: false, isInMacApp: false, accountType: 'free' })) {
      expect(option.planNote).toBeUndefined();
    }
  });

  it('sends a paying or already-set-up account to Settings for the hub', () => {
    for (const accountType of ['standard', 'cloud']) {
      const subscribed = byId(
        { onMac: false, isInMacApp: false, accountType, canAddInSettings: true }, 'hub');
      expect(subscribed.opensSettings, accountType).toBe(true);
      expect(subscribed.detail, accountType).toContain('Opens Settings');
    }

    const hasHome = byId(
      { onMac: false, isInMacApp: false, hasHomes: true, canAddInSettings: true }, 'hub');
    expect(hasHome.opensSettings).toBe(true);

    // Nowhere to hand over to: the wizard's own step deals with it.
    const noHandOver = byId({ onMac: false, isInMacApp: false, accountType: 'cloud' }, 'hub');
    expect(noHandOver.opensSettings).toBe(false);
  });

  it('shows the hub but does not offer it while signups are paused', () => {
    const paused = byId({ onMac: false, isInMacApp: false, cloudSignupsAvailable: false }, 'hub');
    expect(paused.disabled).toBe(true);
    expect(paused.detail).toContain('paused');
    // Paused wins over the Settings hand-over, so a disabled row never claims
    // to open something.
    const pausedWithHomes = byId(
      { onMac: false, isInMacApp: false, cloudSignupsAvailable: false, hasHomes: true, canAddInSettings: true }, 'hub');
    expect(pausedWithHomes.disabled).toBe(true);
    expect(pausedWithHomes.opensSettings).toBe(false);
  });

  it('never pauses someone who already pays for it', () => {
    for (const accountType of ['standard', 'cloud']) {
      const subscribed = byId(
        { onMac: false, isInMacApp: false, accountType, cloudSignupsAvailable: false }, 'hub');
      expect(subscribed.disabled, accountType).toBe(false);
    }
  });
});

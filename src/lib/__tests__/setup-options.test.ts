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

  it('says a plan is active once, on the answer it pays for', () => {
    const standard = setupOptions({ onMac: false, isInMacApp: false, accountType: 'standard' });
    expect(standard.find(o => o.id === 'mac')!.planNote).toBe('Standard plan active');
    expect(standard.find(o => o.id === 'hub')!.planNote).toBeUndefined();

    const cloud = setupOptions({ onMac: false, isInMacApp: false, accountType: 'cloud' });
    expect(cloud.find(o => o.id === 'hub')!.planNote).toBe('Cloud plan active');
    expect(cloud.find(o => o.id === 'mac')!.planNote).toBeUndefined();
  });

  it('sends a paying or already-set-up account to Settings for the hub', () => {
    const subscribed = byId(
      { onMac: false, isInMacApp: false, accountType: 'cloud', canAddInSettings: true }, 'hub');
    expect(subscribed.opensSettings).toBe(true);
    expect(subscribed.detail).toContain('Opens Settings');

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
    const subscribed = byId(
      { onMac: false, isInMacApp: false, accountType: 'cloud', cloudSignupsAvailable: false }, 'hub');
    expect(subscribed.disabled).toBe(false);
  });
});

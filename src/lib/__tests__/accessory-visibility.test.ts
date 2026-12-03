import { describe, it, expect } from 'vitest';
import {
  isAccessoryHidden,
  shouldFilterAccessoryOut,
  hiddenAccessoriesOf,
  isAccessoryHiddenIn,
  toggleAccessoryHidden,
} from '../accessory-visibility';

const LAMP = 'C7577A45-CD64-408E-9D4B-7BC55F899F4F';
const AIRCON = 'AAAA1111-0000-0000-0000-000000000000';
const HIDDEN = [LAMP];

describe('a hidden accessory stays hidden even while it is on show', () => {
  it('is still hidden when hidden things are being shown', () => {
    // Same distinction room-visibility exists for: Edit Layout reveals hidden
    // tiles, and the answer to "drop it right now" flips while the stored
    // state must not — otherwise the revealed tile offers to Hide itself again.
    expect(isAccessoryHidden(HIDDEN, LAMP)).toBe(true);
    expect(shouldFilterAccessoryOut(HIDDEN, LAMP, true)).toBe(false);
  });

  it('is dropped from the view when hidden things are not being shown', () => {
    expect(shouldFilterAccessoryOut(HIDDEN, LAMP, false)).toBe(true);
  });

  it('leaves an accessory nobody hid alone, either way', () => {
    expect(isAccessoryHidden(HIDDEN, AIRCON)).toBe(false);
    expect(shouldFilterAccessoryOut(HIDDEN, AIRCON, false)).toBe(false);
  });

  it('treats a room that has never hidden anything as all-visible', () => {
    expect(isAccessoryHidden(undefined, LAMP)).toBe(false);
    expect(shouldFilterAccessoryOut(undefined, LAMP, false)).toBe(false);
  });
});

describe('hiding an accessory hides it everywhere', () => {
  it('hides it from a clean slate, in every list a reader might look at', () => {
    const next = toggleAccessoryHidden(undefined, LAMP);
    expect(next).toEqual({ hiddenAccessories: [LAMP], hiddenAccessoriesHome: [LAMP], hiddenAccessoriesRoom: [LAMP] });
    expect(isAccessoryHiddenIn(next, LAMP)).toBe(true);
  });

  it('brings it back everywhere', () => {
    const shown = toggleAccessoryHidden(toggleAccessoryHidden(undefined, LAMP), LAMP);
    expect(isAccessoryHiddenIn(shown, LAMP)).toBe(false);
    expect(shown).toEqual({ hiddenAccessories: [], hiddenAccessoriesHome: [], hiddenAccessoriesRoom: [] });
  });

  it('leaves other accessories alone', () => {
    const both = toggleAccessoryHidden(toggleAccessoryHidden(undefined, LAMP), AIRCON);
    expect(hiddenAccessoriesOf(toggleAccessoryHidden(both, LAMP))).toEqual([AIRCON]);
  });
});

describe('a layout written while the home view and the room hid separately', () => {
  // The migration is the read: hidden anywhere is hidden now.
  it('counts one hidden from the home view only as hidden', () => {
    expect(isAccessoryHiddenIn({ hiddenAccessoriesHome: [LAMP], hiddenAccessoriesRoom: [] }, LAMP)).toBe(true);
  });

  it('counts one hidden from its room only as hidden', () => {
    expect(isAccessoryHiddenIn({ hiddenAccessoriesHome: [], hiddenAccessoriesRoom: [LAMP] }, LAMP)).toBe(true);
  });

  it('counts the single list from before the split', () => {
    expect(isAccessoryHiddenIn({ hiddenAccessories: HIDDEN }, LAMP)).toBe(true);
  });

  it('brings a half-hidden accessory back everywhere in one toggle', () => {
    const next = toggleAccessoryHidden({ hiddenAccessoriesHome: [LAMP], hiddenAccessoriesRoom: [] }, LAMP);
    expect(isAccessoryHiddenIn(next, LAMP)).toBe(false);
  });

  it('agrees with the cloud hide tool, which writes both lists', () => {
    // homes_extras.apply_hidden writes home and room together.
    expect(isAccessoryHiddenIn({ hiddenAccessoriesHome: [LAMP], hiddenAccessoriesRoom: [LAMP], hiddenAccessories: [LAMP] }, LAMP)).toBe(true);
    expect(hiddenAccessoriesOf({ hiddenAccessoriesHome: [LAMP], hiddenAccessoriesRoom: [LAMP], hiddenAccessories: [LAMP] })).toEqual([LAMP]);
  });

  it('treats a room that has never hidden anything as all-visible', () => {
    expect(hiddenAccessoriesOf(undefined)).toEqual([]);
  });
});

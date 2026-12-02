/**
 * Whether this device keeps the left menu hidden.
 *
 * On a desktop the menu is a permanent column, and on a small window it takes
 * a fifth of the width from the thing you came to look at. Hiding it is a
 * choice about this screen, not about the account — the same person wants it
 * gone on a laptop and there on a wide monitor — so it lives in localStorage
 * beside the other per-device preferences, not in synced settings.
 *
 * Absent means shown. A leaf: no React, no `window` beyond the storage
 * accessor, which is passed in for tests.
 */

export const LEFT_MENU_HIDDEN_KEY = 'homecast-left-menu-hidden';

function storageOrNull(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Some contexts throw on the accessor itself (private windows, blocked
    // site data). No storage means no preference: the menu is shown.
    return null;
  }
}

export function readLeftMenuHidden(storage?: Storage): boolean {
  try {
    return storageOrNull(storage)?.getItem(LEFT_MENU_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeLeftMenuHidden(hidden: boolean, storage?: Storage): void {
  try {
    const store = storageOrNull(storage);
    if (!store) return;
    if (hidden) store.setItem(LEFT_MENU_HIDDEN_KEY, '1');
    else store.removeItem(LEFT_MENU_HIDDEN_KEY);
  } catch {
    // Nowhere to remember it. The menu still hides for this visit.
  }
}

/**
 * Whether the menu is actually hidden right now.
 *
 * The preference only applies where the menu is a column to begin with, and
 * only where there is a way back:
 *  - on a phone-width screen the menu is already a drawer;
 *  - under the iOS native bar the web header, and the button on it that brings
 *    the menu back, is not on screen;
 *  - with no home to show there is no menu and no header button;
 *  - the tour points at rows in the menu, so it is shown while the tour runs.
 */
export function leftMenuIsHidden({ preference, isMobile, nativeHeaderActive, hasContentAccess, tourRunning }: {
  preference: boolean;
  isMobile: boolean;
  nativeHeaderActive: boolean;
  hasContentAccess: boolean;
  tourRunning: boolean;
}): boolean {
  return preference && !isMobile && !nativeHeaderActive && hasContentAccess && !tourRunning;
}

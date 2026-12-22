import type { HomeKitHome } from '@/native/homekit-bridge';

export interface HubLine {
  key: string;
  state: 'ok' | 'stop';
  title: string;
  detail: string;
}

/**
 * What this device knows about the hub of each home the cloud relay could be
 * invited to, for the step that sells it.
 *
 * Empty means nothing is known (a browser, an older app, no homes yet), and
 * the caller then states the requirement without claiming to have checked. A
 * home this person can only look at is left out: they cannot invite a relay to
 * it, so its hub is not their question.
 */
export function hubLines(homes: HomeKitHome[]): HubLine[] {
  const lines: HubLine[] = [];
  for (const home of homes) {
    if (home.isAdmin === false) continue;
    if (home.homeHub === 'connected') {
      lines.push({ key: home.id, state: 'ok', title: home.name, detail: 'Home hub connected' });
    } else if (home.homeHub === 'disconnected') {
      lines.push({ key: home.id, state: 'stop', title: home.name, detail: 'Home hub not responding. Check your Apple TV or HomePod is on' });
    } else if (home.homeHub === 'none') {
      lines.push({ key: home.id, state: 'stop', title: home.name, detail: 'No home hub. It needs an Apple TV or HomePod' });
    }
  }
  return lines;
}

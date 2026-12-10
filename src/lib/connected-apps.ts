/**
 * What an app, or a token, may reach — in words.
 *
 * An authorised app's row used to carry its six OAuth scopes as tags
 * ("mcp:read", "mcp:write", "mcp:admin", "read", "write", "admin"), which every
 * app is granted alike and which say nothing a person can act on. What
 * actually differs between two apps, and what the owner can change, is which
 * homes each reaches and whether it may control them or only look: the
 * per-home roles. These functions read those.
 */

export type HomeRole = 'view' | 'control';

export interface ReachedHome {
  name: string;
  role: HomeRole;
}

/** The stored `{ homeId: role }` map; anything unreadable is nothing. */
export function parseHomePermissions(raw: string | null | undefined): Record<string, HomeRole> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>)
        .filter(([, role]) => role === 'view' || role === 'control'),
    ) as Record<string, HomeRole>;
  } catch {
    return {};
  }
}

/**
 * The homes it reaches, by name.
 *
 * By name because the stored map may list more than one id for the same
 * physical home (an owned copy and a cloud-relay copy); where the two copies
 * disagree, the one that allows more is what the app can do. A home the
 * account no longer has is left out.
 */
export function reachedHomes(
  permissions: Record<string, HomeRole>,
  homes: readonly { id: string; name: string }[],
): ReachedHome[] {
  const names = new Map(homes.map(home => [home.id, home.name]));
  const byName = new Map<string, HomeRole>();
  for (const [homeId, role] of Object.entries(permissions)) {
    const name = names.get(homeId);
    if (!name) continue;
    if (byName.get(name) !== 'control') byName.set(name, role);
  }
  return [...byName].map(([name, role]) => ({ name, role }));
}

/** How many homes there are to reach, counting two copies of one home once. */
export function homeCount(homes: readonly { name: string }[]): number {
  return new Set(homes.map(home => home.name)).size;
}

/**
 * Two words for a row: "Full access", "View only", "2 of 3 homes", "No homes".
 *
 * "Full access" is every home, with control of each — nothing left to grant.
 */
export function accessSummary(reached: readonly ReachedHome[], total: number): string {
  if (reached.length === 0) return 'No homes';
  if (reached.length >= total) {
    if (reached.every(home => home.role === 'control')) return 'Full access';
    if (reached.every(home => home.role === 'view')) return 'View only';
    return 'All homes';
  }
  return `${reached.length} of ${total} ${total === 1 ? 'home' : 'homes'}`;
}

/**
 * What can be said of an app's reach from here.
 *
 * - `everything`: nothing is listed for it at all, which the server reads as
 *   no restriction.
 * - `known`: every home it lists is one this account's list of homes names,
 *   so the homes can be named, counted and changed.
 * - `unnamed`: it lists homes, but not (all) by ids this list of homes uses.
 *   The server keeps an app's homes under the home's stable id, and may add a
 *   second id for the same home; the list of homes here carries only the one
 *   the relay reports. Its roles can still be read, but which homes they are
 *   cannot, and counting them would be a guess. Writing a new list from here
 *   would replace homes it cannot see — so in this state nothing is edited.
 */
export type AppReach =
  | { kind: 'everything' }
  | { kind: 'known'; homes: ReachedHome[]; total: number }
  | { kind: 'unnamed'; roles: HomeRole[] };

export function appReach(
  raw: string | null | undefined,
  homes: readonly { id: string; name: string }[],
  /**
   * The server's own answer, where it gives one: the homes it reaches, by the
   * ids `homes` uses. It resolves a home's several ids to one home, so with it
   * every home can be named.
   */
  resolved?: readonly { id: string; name: string; role: HomeRole }[] | null,
): AppReach {
  if (resolved) {
    return {
      kind: 'known',
      homes: reachedHomes(Object.fromEntries(resolved.map(home => [home.id, home.role])), resolved),
      total: Math.max(homeCount(homes), homeCount(resolved)),
    };
  }
  const permissions = parseHomePermissions(raw);
  const entries = Object.entries(permissions);
  if (entries.length === 0) return { kind: 'everything' };
  const known = new Set(homes.map(home => home.id));
  if (entries.every(([homeId]) => known.has(homeId))) {
    return { kind: 'known', homes: reachedHomes(permissions, homes), total: homeCount(homes) };
  }
  return { kind: 'unnamed', roles: entries.map(([, role]) => role) };
}

/** Two words for a row, whatever can be told: "Full access", "2 of 3 homes", "Can control". */
export function reachWords(reach: AppReach): string {
  if (reach.kind === 'everything') return 'Full access';
  if (reach.kind === 'known') return accessSummary(reach.homes, reach.total);
  if (reach.roles.every(role => role === 'control')) return 'Can control';
  if (reach.roles.every(role => role === 'view')) return 'View only';
  return 'View and control';
}

/** What it can do, for the two lines of an app's own page. */
export function reachCan(reach: AppReach): { see: boolean; control: boolean } {
  if (reach.kind === 'everything') return { see: true, control: true };
  const roles = reach.kind === 'known' ? reach.homes.map(home => home.role) : reach.roles;
  return { see: roles.length > 0, control: roles.includes('control') };
}


/** "2 Dec", or "2 Dec 2025" for another year. Written the way the reader's locale writes it. */
export function shortDate(iso: string | null | undefined, now: Date = new Date(), locale?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** "used 2 Dec" / "never used". */
export function usedWords(lastUsedAt: string | null | undefined, now: Date = new Date(), locale?: string): string {
  const when = shortDate(lastUsedAt, now, locale);
  return when ? `used ${when}` : 'never used';
}

/** An address as it is shown: without the scheme, which the copy still carries. */
export function displayAddress(url: string): string {
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
}

import { useSyncExternalStore } from 'react';
import { useAuth } from '@/contexts/AuthContext';

/**
 * The signed-in person's name, including one they have just saved.
 *
 * The auth context's user is read at sign-in and not refreshed by a save, so a
 * name changed on the Account page would still read the old way everywhere
 * else until the next sign-in. The Account page kept its own copy for that;
 * now the name is also at the head of Settings on a phone, so the copy lives
 * here, where both read it.
 *
 * Kept per user id: a name saved by one account is not shown for the next one
 * to sign in on this device.
 */
let saved: { userId: string; name: string | null } | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const snapshot = () => saved;

/** Record a name the server has accepted (`null` for one removed). */
export function rememberSavedName(userId: string, name: string | null): void {
  saved = { userId, name };
  listeners.forEach(listener => listener());
}

/** For tests: forget any saved name. */
export function forgetSavedName(): void {
  saved = null;
  listeners.forEach(listener => listener());
}

export function useAccountName(): string | null {
  const { user } = useAuth();
  const override = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (override && user && override.userId === user.id) return override.name;
  return user?.name ?? null;
}

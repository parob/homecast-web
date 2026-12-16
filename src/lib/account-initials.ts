/** An account's initials — from the name once there is one, the address until then. */
export function accountInitials(name: string | null, email: string): string {
  const parts = (name?.trim() || email).split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0]?.slice(0, 2) ?? '').toUpperCase();
}

export const ACCOUNT_AVATAR_GRADIENT = 'linear-gradient(135deg, #5aa9ff, #5452d2)';

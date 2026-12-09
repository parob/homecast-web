import { useEffect, useRef, useState } from 'react';
import { Check, House, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { appleHomeNotice, noticeLabel, type AppleHomeNotice as Notice } from '@/lib/apple-home/info';
import type { AppleHomeInfo, AppleHomeState } from '@/lib/apple-home/types';

/** How long each line stays. Reconnecting stays for as long as it is true. */
const SHOWN_MS: Record<Notice, number | null> = { disconnected: 8000, reconnecting: null, reconnected: 4000 };

/**
 * One line on the dashboard when the home on screen has lost its place in
 * Apple Home, and one when it is back.
 *
 * It says it once. A home that stays disconnected does not keep a banner on
 * the screen: Settings shows the state for as long as it lasts, and Homecast
 * sends a notification if it does. Tapping it goes to the home's settings.
 */
export function AppleHomeNotice({ homeId, info, announcing, onOpen }: {
  homeId: string | null;
  info: AppleHomeInfo;
  announcing: boolean;
  onOpen?: () => void;
}) {
  const seen = useRef<{ homeId: string | null; state: AppleHomeState | null }>({ homeId: null, state: null });
  const said = useRef(new Set<string>());
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    const was = seen.current.homeId === homeId ? seen.current.state : null;
    seen.current = { homeId, state: info.available ? info.state : null };
    const next = appleHomeNotice(was, info, announcing);
    if (next === null) {
      // Back to normal with nothing to say: whatever was said about being away goes.
      setNotice((current) => (current === 'reconnected' ? current : null));
      return;
    }
    // Being away is said once for a home while this screen is open.
    const key = `${homeId}:${next}`;
    if (next === 'disconnected' && said.current.has(key)) return;
    said.current.add(key);
    if (next === 'reconnected') said.current.delete(`${homeId}:disconnected`);
    setNotice(next);
    const lasts = SHOWN_MS[next];
    if (lasts === null) return;
    const timer = setTimeout(() => setNotice((current) => (current === next ? null : current)), lasts);
    return () => clearTimeout(timer);
  }, [homeId, info, announcing]);

  if (!notice) return null;
  const Icon = notice === 'reconnected' ? Check : notice === 'reconnecting' ? Loader2 : House;
  return (
    <button
      type="button"
      role="status"
      aria-live="polite"
      data-testid="apple-home-notice"
      onClick={onOpen}
      className={cn(
        'fixed left-1/2 z-50 -translate-x-1/2',
        'top-[calc(env(safe-area-inset-top)+0.75rem)]',
        'flex items-center gap-2 rounded-full px-3 py-1.5',
        'bg-black/70 text-white backdrop-blur-xl shadow-lg',
        'text-xs font-medium',
        'animate-in fade-in slide-in-from-top-2 duration-300',
      )}
    >
      <Icon className={cn('h-3.5 w-3.5 shrink-0', notice === 'reconnecting' && 'animate-spin')} />
      {noticeLabel(notice)}
    </button>
  );
}

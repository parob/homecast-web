import { useEffect, useState } from 'react';
import { saysNotShowing } from '@/lib/apple-home/info';
import type { AppleHomeInfo } from '@/lib/apple-home/types';

/**
 * The one line a home says about Apple Home, and only when something is
 * wrong: its tiles have not been showing there for five minutes.
 *
 * Nothing while it works, nothing while a phone at home is bringing it back,
 * and nothing for the second a hub drops whenever what is shown changes. The
 * states, the home hub and the history are in Settings for whoever goes
 * looking; Why opens them.
 */
export function AppleHomeLine({ info, onWhy }: { info: AppleHomeInfo; onWhy?: () => void }) {
  const away = info.available && info.state === 'disconnected';
  const [now, setNow] = useState(() => Date.now());
  // An absence becomes worth saying by lasting, so the clock is watched while there is one.
  useEffect(() => {
    if (!away) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, [away]);

  if (!saysNotShowing(info, now)) return null;
  return (
    <div
      role="status"
      data-testid="apple-home-line"
      className="mb-4 flex items-center gap-3 rounded-2xl border border-[#7a5a1c] bg-[#3a2a10] px-4 py-3 text-white"
    >
      <div className="min-w-0 flex-1">
        <div className="text-base font-semibold">Not showing in Apple Home</div>
        <div className="text-sm text-[#e7c98a]">Open Homecast at home to reconnect</div>
      </div>
      {onWhy && (
        <button
          type="button"
          onClick={onWhy}
          className="shrink-0 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          Why
        </button>
      )}
    </div>
  );
}

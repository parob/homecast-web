import { useEffect, useState } from 'react';
import { Check, CircleAlert } from 'lucide-react';
import { HomeKit, isLocalCapable } from '@/native/homekit-bridge';
import { hubLines, type HubLine } from '@/lib/home-hub';

/**
 * The home hub the cloud relay needs, checked where it can be.
 *
 * Nothing here stops the purchase: Standard also covers a relay on your own
 * Mac, which needs no hub, and a hub that is off now may be on tonight.
 */
export function HomeHubCheck() {
  const [lines, setLines] = useState<HubLine[]>([]);

  useEffect(() => {
    if (!isLocalCapable()) return;
    let gone = false;
    const look = () => {
      HomeKit.listHomes().then(
        homes => { if (!gone) setLines(hubLines(homes)); },
        () => { /* No HomeKit access: the requirement below still stands. */ },
      );
    };
    // Again on return, since the fix is often made in Apple Home.
    const onVisible = () => { if (document.visibilityState === 'visible') look(); };
    look();
    document.addEventListener('visibilitychange', onVisible);
    return () => { gone = true; document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  if (lines.length === 0) {
    return <p className="text-xs text-amber-600">Requires an Apple Home Hub (Apple TV or HomePod)</p>;
  }

  return (
    <ul className="max-h-40 space-y-1.5 overflow-y-auto" aria-label="Home hubs">
      {lines.map(line => (
        <li key={line.key} className="flex items-start gap-2 text-xs">
          {line.state === 'ok'
            ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
            : <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />}
          <span className="min-w-0">
            <span className="block truncate font-medium">{line.title}</span>
            <span className="block text-muted-foreground">{line.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

import { useEffect, useState, type ComponentType } from 'react';
import { toast } from 'sonner';
import { fetchQuietly, isLikelyOffline } from '@/lib/stale-bundle';

/**
 * A dialog whose code is fetched the first time it is opened, or ahead of that
 * with `preload`.
 *
 * Not React.lazy, for two reasons. A failed React.lazy stays failed until the
 * page reloads, and it throws: with no network, opening Settings would replace
 * a working home with an error screen. This says so, closes, and tries again on
 * the next press. With a network the chunk is gone because a deploy renamed it,
 * and that is thrown, so ErrorBoundary offers the reload that fixes it.
 *
 * And a dialog must be mounted closed before it opens, as it was when it came
 * with the page: ones that decide phone or desktop in an effect would otherwise
 * draw the wrong one first.
 */
export function lazyDialog<P extends { open: boolean; onOpenChange: (open: boolean) => void }>(load: () => Promise<ComponentType<P>>) {
  let Loaded: ComponentType<P> | null = null;
  let loading: Promise<void> | null = null;

  const fetchCode = () => {
    loading ??= load().then(
      (component) => { Loaded = component; },
      (error) => { loading = null; throw error; },
    );
    return loading;
  };

  /** Fetch it now, for later. A failure is not shown: opening it will ask again. */
  const preload = () => fetchQuietly(fetchCode).catch(() => {});

  /** `onUnavailable`: it was opened with no network to fetch it over. Closes it, unless told otherwise. */
  function LazyDialog({ onUnavailable, ...props }: P & { onUnavailable?: () => void }) {
    const wanted = props.open;
    const [mounted, setMounted] = useState(false);
    const [error, setError] = useState<unknown>(null);

    useEffect(() => {
      if (!wanted || mounted) return;
      let gone = false;
      fetchCode().then(
        () => { if (!gone) setMounted(true); },
        (reason) => {
          if (gone) return;
          if (!isLikelyOffline()) { setError(reason); return; }
          toast.error('Check your connection and try again.');
          if (onUnavailable) onUnavailable();
          else props.onOpenChange(false);
        },
      );
      return () => { gone = true; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wanted, mounted]);

    if (error) throw error;
    if (!mounted || !Loaded) return null;
    return <MountedClosed Dialog={Loaded} props={props as unknown as P} />;
  }

  return Object.assign(LazyDialog, { preload });
}

function MountedClosed<P extends { open: boolean }>({ Dialog, props }: { Dialog: ComponentType<P>; props: P }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => setSettled(true), []);
  return <Dialog {...props} open={props.open && settled} />;
}

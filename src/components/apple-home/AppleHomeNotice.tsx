import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { appleHomeNotice, noticeLabel } from '@/lib/apple-home/info';
import type { AppleHomeInfo, AppleHomeState } from '@/lib/apple-home/types';

/**
 * Says so when the home on screen has lost its place in Apple Home, and when
 * it is back.
 *
 * Said the way the app says everything of this kind: a toast, which already
 * has a place on every screen and goes by itself. The first version drew its
 * own pill at the top of the screen, where it sat over the home's name on a
 * phone and, once "reconnecting" had been shown, never left.
 *
 * It says each thing once. A home that stays disconnected does not keep
 * telling: Settings shows the state for as long as it lasts, and Homecast
 * sends a notification if it does.
 */
export function AppleHomeNotice({ homeId, info, onOpen }: {
  homeId: string | null;
  info: AppleHomeInfo;
  /** No longer shown: the phone brings the home back without saying it is trying. */
  announcing?: boolean;
  onOpen?: () => void;
}) {
  const seen = useRef<{ homeId: string | null; state: AppleHomeState | null }>({ homeId: null, state: null });
  const said = useRef(new Set<string>());
  const state: AppleHomeState | null = info.available ? info.state : null;

  useEffect(() => {
    const was = seen.current.homeId === homeId ? seen.current.state : null;
    seen.current = { homeId, state };
    // Announcing is left out on purpose: whether this device is helping is not news.
    const next = appleHomeNotice(was, info, false);
    if (next === null) return;
    const key = `${homeId}:${next}`;
    if (next === 'disconnected') {
      if (said.current.has(key)) return;
      said.current.add(key);
      toast.message(noticeLabel(next), {
        id: `apple-home-${homeId}`,
        description: 'Open Homecast at home to reconnect.',
        action: onOpen ? { label: 'Settings', onClick: onOpen } : undefined,
      });
      return;
    }
    // Back: said only to someone who was told it had gone, in place of that line.
    if (!said.current.delete(`${homeId}:disconnected`)) return;
    toast.success(noticeLabel(next), { id: `apple-home-${homeId}` });
    // `info` is a new object on every poll; the state is what this follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeId, state]);

  return null;
}

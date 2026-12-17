/**
 * The real app, in a frame.
 *
 * Not a drawing of the dashboard: the dashboard, loaded from `/demo`, where it
 * runs on a sandbox household (see src/demo/mode.ts). A frame because the app
 * assumes it owns a whole page — fixed bars, dialogs and menus portalled to
 * the body, the page's own scroll — and inside one it can go on assuming that.
 *
 * Size. The app is shown at its own size wherever there is room, so its type
 * is the size it is in the product and is drawn sharp. Only when the column is
 * narrower than the app's desktop layout needs (`minWidth`) is it laid out at
 * that width and scaled down to fit, rather than left to fall back to its
 * phone layout inside a wide window. Shrinking it by default made a
 * dashboard-shaped picture with type too small to read.
 *
 * Arrival. An app does not appear all at once: it paints a skeleton, then its
 * content, then swaps in the home's wallpaper, and things shift as they land.
 * That is fine in the app and reads as glitching in a hero. So the frame stays
 * out of sight until the app has its controls, its wallpaper and its fonts,
 * and has held still for a moment; then it fades in over the same wallpaper.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cx } from '@/components/marketing/landing/demos/util';

/**
 * Draw the framed app as one picture before anything outside it clips it.
 *
 * The app's glass (its tiles, Agent's window) blurs what is behind it, and a
 * browser draws each blur on a layer of its own. Inside a frame those layers
 * get past clipping: past the rounded corners of whatever holds the frame, and
 * past the app's own clip path on the element that blurs, so Agent's tab and
 * window, which are one shape cut from one rectangle, came out as the whole
 * rectangle. A mask, even one that hides nothing, makes the browser flatten
 * the frame first, and every clip then applies to the flattened picture.
 * Measured in Chrome, 2026-12: right at the top level, wrong in a frame, right
 * in a frame with this.
 */
const ONE_PICTURE = '[mask-image:linear-gradient(#000,#000)]';

/** How long the app must go without changing before it is shown. */
const QUIET_MS = 700;
/** Shown regardless after this long: a slow start must not leave the hero empty for ever. */
const GIVE_UP_MS = 12_000;

export function RealApp({ minWidth = 1040, className }: {
  /**
   * The narrowest the app is laid out at. The default is the least its desktop
   * layout needs to show a full sidebar and three tiles across; a phone frame
   * passes a phone's width.
   */
  minWidth?: number;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState<{ width: number; height: number; scale: number } | null>(null);
  const [settled, setSettled] = useState(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      const width = Math.max(el.clientWidth, minWidth);
      const scale = el.clientWidth / width;
      setSize({ width, height: Math.round(el.clientHeight / scale), scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [minWidth]);

  // Watch the app arrive, and show it once it has stopped moving.
  const mounted = size !== null;
  useEffect(() => {
    if (!mounted || settled) return;
    const started = Date.now();
    let lastChange = Date.now();
    let lastSeen = '';
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now - started > GIVE_UP_MS) { setSettled(true); return; }
      let seen = '';
      let ready = false;
      try {
        const doc = frame.current?.contentDocument;
        if (doc) {
          const controls = doc.querySelector('[data-tour="header-menu"]');
          const pictures = [...doc.images];
          // What is on screen, coarsely: enough to tell "still arriving" from "still".
          seen = `${doc.querySelectorAll('button').length}|${pictures.map((image) => image.currentSrc).join(',')}|${doc.body.scrollHeight}`;
          ready = !!controls && pictures.every((image) => image.complete) && doc.fonts.status === 'loaded';
        }
      } catch { /* the frame is between documents */ }
      if (seen !== lastSeen) { lastSeen = seen; lastChange = now; }
      if (ready && now - lastChange >= QUIET_MS) setSettled(true);
    }, 100);
    return () => window.clearInterval(timer);
  }, [mounted, settled]);

  return (
    <div ref={box} className={cx('relative overflow-hidden', ONE_PICTURE, className)}>
      {size && (
        <iframe
          ref={frame}
          src="/demo"
          title="Homecast, running on a demo home"
          className={cx('absolute left-0 top-0 border-0 transition-opacity duration-500', settled ? 'opacity-100' : 'opacity-0')}
          style={{ width: size.width, height: size.height, transform: size.scale === 1 ? undefined : `scale(${size.scale})`, transformOrigin: 'top left' }}
        />
      )}
      {!settled && (
        <div className="absolute inset-0 flex items-center justify-center" role="status" aria-label="Loading the demo">
          <Loader2 className="h-6 w-6 animate-spin text-white/70" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

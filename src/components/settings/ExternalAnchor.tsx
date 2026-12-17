import type { MouseEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A link out of the app.
 *
 * Inside the Mac and iOS apps a `target="_blank"` link goes nowhere — the
 * WKWebView ignores it — so there the click is handed to the native `openUrl`
 * bridge instead. Everywhere else it is an ordinary link, which keeps
 * middle-click, copy-link and the status bar working.
 */
export function ExternalAnchor({ href, children, className }: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const onClick = (e: MouseEvent) => {
    const bridge = (window as Window & {
      webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string; url: string }) => void } } };
    }).webkit?.messageHandlers?.homecast;
    if (!bridge) return;
    e.preventDefault();
    bridge.postMessage({ action: 'openUrl', url: href });
  };
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      className={cn('text-primary hover:underline', className)}
    >
      {children}
    </a>
  );
}

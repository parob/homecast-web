import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isDemo } from '@/demo/mode';
import { demoBarPlacement, isFramed, leaveDemoHome, type DemoBarPlacement } from '@/demo/entry';
import { useIsMobile } from '@/hooks/use-mobile';
import { useNativeHeaderActive } from '@/hooks/useNativeHeader';

/**
 * "Demo home" and "Connect yours", at the top of the demo home.
 *
 * Mounted in two places — the header and the top of the page — and drawn by
 * whichever one `demoBarPlacement` names, so the Dashboard only says where the
 * slots are. Nothing at all outside the demo, and nothing in the home page's
 * frame of it, where the website would be talking to itself.
 */
export function DemoHomeBar({ placement }: { placement: DemoBarPlacement }) {
  const isMobile = !!useIsMobile();
  const nativeHeaderActive = useNativeHeaderActive();
  if (!isDemo || isFramed()) return null;
  if (demoBarPlacement({ isMobile, nativeHeaderActive }) !== placement) return null;

  const pill = 'inline-flex h-[1.8rem] shrink-0 items-center rounded-full px-[0.8rem] text-xs font-semibold leading-none shadow-sm';
  return (
    <div
      data-testid="demo-home-bar"
      data-placement={placement}
      className={cn(
        'flex items-center gap-2 window-no-drag',
        // On the page it is the first row, spanning it as the drawing has it:
        // the label on the left, the way out on the right.
        placement === 'page' && 'mt-[0.4rem] mb-[0.6rem] justify-between pl-1',
      )}
    >
      <span data-testid="demo-home-pill" className={cn(pill, 'bg-primary text-primary-foreground')}>
        Demo home
      </span>
      <button
        type="button"
        data-testid="demo-connect-yours"
        onClick={() => leaveDemoHome()}
        className={cn(pill, 'gap-1 bg-white pr-[0.55rem] text-neutral-900 transition-colors hover:bg-neutral-100 active:bg-neutral-200')}
      >
        Connect yours
        <ChevronRight className="h-[0.8rem] w-[0.8rem]" aria-hidden />
      </button>
    </div>
  );
}

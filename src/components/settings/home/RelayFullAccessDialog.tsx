/**
 * How to let Homecast edit a home's scenes and automations.
 *
 * Opened from the "Can add and edit accessories" row on a home's page. Short on purpose:
 * one sentence on what it gives, then the four taps. It used to open on a
 * sparkle icon, a title naming the mechanism ("Give the relay Full access"),
 * two paragraphs and a boxed, upper-case "In the Apple Home app" — for a
 * setting the home works perfectly well without.
 */

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  homeEditPermissionSteps,
  HOMEKIT_EDIT_PERMISSION_ALIAS,
  HOMEKIT_EDIT_PERMISSION_GAIN,
  HOMEKIT_EDIT_PERMISSION_WITHOUT,
  type RelayKind,
} from '@/lib/homekit-errors';

export function RelayFullAccessDialog({ open, onOpenChange, relayKind, relayEmail }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  relayKind: RelayKind;
  /** The relay's address in Apple Home's People list, when we know it. */
  relayEmail?: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <div className="space-y-1 pr-6">
          <DialogTitle className="text-base font-semibold">Allow editing</DialogTitle>
          <DialogDescription>
            {HOMEKIT_EDIT_PERMISSION_GAIN} {HOMEKIT_EDIT_PERMISSION_WITHOUT}
          </DialogDescription>
        </div>

        <ol className="space-y-2.5 text-sm">
          {homeEditPermissionSteps(relayKind, relayEmail).map((step, i) => (
            <li key={step} className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
                {i + 1}
              </span>
              <span className="min-w-0 break-words">{step}</span>
            </li>
          ))}
        </ol>

        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-muted-foreground">{HOMEKIT_EDIT_PERMISSION_ALIAS}</p>
          <Button size="sm" onClick={() => onOpenChange(false)}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

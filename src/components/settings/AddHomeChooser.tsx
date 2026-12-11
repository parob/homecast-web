import { Cloud, Laptop, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { CLOUD_SIGNUPS_PAUSED } from '@/lib/cloud-relay-copy';
import { PAID_PLAN_NAME } from '@/lib/plan';
import { SettingsCard } from './kit';

/**
 * "Add a home" — the ways a home comes into Homecast, side by side.
 *
 * The button used to say "Add to cloud relay", which named one of three ways
 * and said nothing about the other two. A home on your Mac needs nothing done
 * here at all, and a home someone shares with you arrives by invitation; only
 * the cloud relay has a setup to start. So this says how each works, and the
 * cloud relay's row is the one with a button.
 */
export function AddHomeChooser({
  open,
  onOpenChange,
  plan,
  cloudSignupsAvailable,
  price,
  onCloudRelay,
  onUpgrade,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `cloud`: can set up a cloud relay home. `basic`: needs the paid plan first. `community`: no cloud at all. */
  plan: 'cloud' | 'basic' | 'community';
  cloudSignupsAvailable: boolean;
  /** The paid plan's monthly price, for the free plan's upgrade line. */
  price: string;
  onCloudRelay: () => void;
  onUpgrade: () => void;
}) {
  const option = (icon: ReactNode, title: string, body: ReactNode, action?: ReactNode, testId?: string) => (
    // One button, placed by the grid: under the words on a phone, where beside
    // them it squeezes the sentence to a few words a line; beside them where
    // there is room.
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2.5 px-4 py-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]" data-testid={testId}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <div className="mt-0.5 text-xs text-muted-foreground">{body}</div>
      </div>
      {action && <div className="col-start-2 sm:col-start-3 sm:row-start-1 sm:self-center">{action}</div>}
    </div>
  );

  const cloudAction = plan === 'cloud'
    ? (
      <Button size="sm" onClick={() => { onOpenChange(false); onCloudRelay(); }}>
        Set up
      </Button>
    )
    : plan === 'basic' && cloudSignupsAvailable
      ? <Button size="sm" variant="outline" onClick={() => { onOpenChange(false); onUpgrade(); }}>Upgrade</Button>
      : undefined;

  const cloudBody = plan === 'basic'
    ? (cloudSignupsAvailable
      ? <>Runs without a Mac. Included with {PAID_PLAN_NAME} ({price}/mo).</>
      : <>Runs without a Mac. {CLOUD_SIGNUPS_PAUSED}</>)
    : <>Runs without a Mac. You invite Homecast's relay into your Apple Home.</>;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" style={{ zIndex: 10030 }} data-testid="add-home-chooser">
        <div className="space-y-1 pr-6">
          <DialogTitle className="text-base font-semibold">Add a home</DialogTitle>
          <DialogDescription>A home comes into Homecast in one of these ways.</DialogDescription>
        </div>

        <SettingsCard>
          {option(
            <Laptop className="h-4 w-4" />,
            'From your Mac',
            <>Homes in your Mac's Apple Home appear here by themselves, while Homecast runs on that Mac.</>,
            undefined,
            'add-home-mac',
          )}
          {plan !== 'community' && option(
            <Cloud className="h-4 w-4" />,
            'On the cloud relay',
            cloudBody,
            cloudAction,
            'add-home-cloud',
          )}
          {plan !== 'community' && option(
            <Users className="h-4 w-4" />,
            'Shared with you',
            <>Its owner invites you from that home's People in their Homecast settings. It appears here once you accept.</>,
            undefined,
            'add-home-shared',
          )}
        </SettingsCard>
      </DialogContent>
    </Dialog>
  );
}

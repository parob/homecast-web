// History: what the automation has done, and what it used to say.
//
// Runs and saved versions were two header buttons opening two panels. They
// answer one question — what happened to this automation — so they are one
// place now: the runs, newest first, and under them the versions it was saved
// as. Opening a run marks it on the outline; restoring a version replaces the
// automation with it.

import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ExecutionHistoryInline, type TraceEntitySource } from './ExecutionHistoryPanel';
import { VersionHistoryInline } from './VersionHistoryPanel';

export function HistoryPanel({
  automationId,
  homeId,
  entitySource,
  onSelectTrace,
  followLive,
  onToggleFollowLive,
  onVersionRestored,
  onClose,
}: {
  automationId: string;
  homeId: string;
  entitySource?: TraceEntitySource;
  onSelectTrace: (parsed: unknown) => void;
  followLive?: boolean;
  onToggleFollowLive?: () => void;
  onVersionRestored: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background" data-testid="history-panel">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
        <h3 className="flex-1 text-[15px] font-semibold">History</h3>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label="Close history" data-testid="history-close">
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <section data-testid="history-runs">
          <h4 className="px-4 pb-1 pt-3 text-xs font-semibold text-muted-foreground">Runs</h4>
          <ExecutionHistoryInline
            automationId={automationId}
            entitySource={entitySource}
            onSelectTrace={onSelectTrace}
            followLive={followLive}
            onToggleFollowLive={onToggleFollowLive}
          />
        </section>
        <section className="border-t" data-testid="history-versions">
          <h4 className="px-4 pb-1 pt-3 text-xs font-semibold text-muted-foreground">Saved versions</h4>
          <VersionHistoryInline automationId={automationId} homeId={homeId} onRestored={onVersionRestored} />
        </section>
      </div>
    </div>
  );
}

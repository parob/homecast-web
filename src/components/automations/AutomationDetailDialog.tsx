import { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Pencil, Trash2, Clock, Zap, Sunrise, MapPin, User } from 'lucide-react';
import { whenHomeKit } from './summary';
import { charLabel, formatValue } from './format';
import { DELETE_AUTOMATION, SET_AUTOMATION_ENABLED } from '@/lib/graphql/mutations';
import { toast } from 'sonner';
import { ViewOnlyHomeDialog } from '@/components/shared/ViewOnlyHomeDialog';
import { useRelayCannotEdit } from '@/hooks/useRelayCannotEdit';
import { InfoButton } from '@/components/settings/kit';
import { translateHomeKitError } from '@/lib/homekit-errors';
import type { HomeKitAutomation, DeleteAutomationResponse, SetAutomationEnabledResponse } from '@/lib/graphql/types';

interface AutomationDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation: HomeKitAutomation;
  onEdit: () => void;
  onDeleted: () => void;
  onUpdated: () => void;
  /** To read, not to change: no Edit, no Delete, and the switch only shows the state. */
  readOnly?: boolean;
}

function getTriggerIcon(trigger: HomeKitAutomation['trigger']) {
  if (trigger.type === 'timer') return <Clock className="h-4 w-4 text-blue-500" />;
  const event = trigger.events?.[0];
  if (!event) return <Zap className="h-4 w-4 text-amber-500" />;
  switch (event.type) {
    case 'significantTime': return <Sunrise className="h-4 w-4 text-orange-500" />;
    case 'location': return <MapPin className="h-4 w-4 text-green-500" />;
    case 'presence': return <User className="h-4 w-4 text-purple-500" />;
    case 'calendar': return <Clock className="h-4 w-4 text-blue-500" />;
    default: return <Zap className="h-4 w-4 text-amber-500" />;
  }
}

function isReadOnlyTrigger(trigger: HomeKitAutomation['trigger']): boolean {
  const event = trigger.events?.[0];
  return event?.type === 'location' || event?.type === 'presence';
}

export function AutomationDetailDialog({ open, onOpenChange, automation, onEdit, onDeleted, onUpdated, readOnly }: AutomationDetailDialogProps) {
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null);

  const [deleteAutomation, { loading: deleting }] = useMutation<DeleteAutomationResponse>(DELETE_AUTOMATION);
  const [setEnabled] = useMutation<SetAutomationEnabledResponse>(SET_AUTOMATION_ENABLED);

  const isEnabled = optimisticEnabled ?? automation.isEnabled;

  // Deleting and enabling/disabling both write to the HomeKit database, so both
  // need edit access. Checked before the mutation so the user is told why
  // rather than watching the switch spring back.
  const [viewOnlyOpen, setViewOnlyOpen] = useState(false);
  const relayCannotEdit = useRelayCannotEdit(automation.homeId);

  const handleDelete = async () => {
    if (relayCannotEdit) { setDeleteConfirm(false); setViewOnlyOpen(true); return; }
    try {
      await deleteAutomation({ variables: { automationId: automation.id, homeId: automation.homeId } });
      setDeleteConfirm(false);
      onOpenChange(false);
      onDeleted();
    } catch (error) {
      console.error('Failed to delete automation:', error);
      setDeleteConfirm(false);
      toast.error('Could not delete automation', { description: translateHomeKitError(error) });
    }
  };

  const handleToggleEnabled = async (checked: boolean) => {
    if (relayCannotEdit) { setViewOnlyOpen(true); return; }
    setOptimisticEnabled(checked);
    try {
      await setEnabled({ variables: { automationId: automation.id, enabled: checked, homeId: automation.homeId } });
      onUpdated();
    } catch (error) {
      console.error('Failed to toggle automation:', error);
      setOptimisticEnabled(null);
      toast.error('Could not update automation', { description: translateHomeKitError(error) });
    }
  };

  const actions = automation.actions ?? [];
  const trigger = automation.trigger;
  const conditions = trigger?.conditions ?? [];

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col p-0 gap-0">
          {/* Header — the ✕ is DialogContent's own, so this row is padded to
              clear it on the right and to share its centre line at the top.

              That top padding is a calc rather than `pt-5` because the ✕ is
              anchored in PX (`top-[16px]`) and sized in REM (`p-2` + `h-4`, so
              2rem tall, centre at 16px + 1rem), while padding is rem — and the
              app scales its root font size up on a phone. `pt-5` lines the two
              up at 16px root and is 4px low at 20px. calc(16px + 0.25rem) puts
              the switch's centre at 16px + 1rem too, at any root size, and is
              exactly pt-5 at the default one. The switch's wrapper is `flex`
              for the same reason: Switch is inline-flex, and a block wrapper
              would sit it on a line box's baseline, a few pixels lower again. */}
          <div className="shrink-0 pl-6 pr-14 pt-[calc(16px+0.25rem)] pb-3">
            <div className="flex items-start gap-3">
              <DialogTitle className="text-base font-semibold leading-tight flex-1 min-w-0">
                {automation.name}
              </DialogTitle>
              <div className="shrink-0 flex">
                <Switch checked={isEnabled} onCheckedChange={handleToggleEnabled} disabled={readOnly} />
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto px-6 pb-4 space-y-4">
            {/* Trigger section */}
            <div className="rounded-xl bg-muted/30 p-3 space-y-1">
              <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Trigger</p>
              <div className="flex items-center gap-2">
                {trigger && getTriggerIcon(trigger)}
                <span className="text-sm font-medium">
                  {trigger && whenHomeKit(trigger).text}
                </span>
              </div>
              {trigger?.timeZone && (
                <p className="text-[10px] text-muted-foreground ml-6">{trigger.timeZone}</p>
              )}
            </div>

            {/* Conditions section */}
            {conditions.length > 0 && (
              <div className="rounded-xl bg-muted/30 p-3 space-y-1">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Conditions</p>
                {conditions.map((cond, i) => (
                  <div key={i} className="text-sm">
                    {cond.type === 'characteristic' && cond.accessoryName && (
                      <span>{cond.accessoryName} {charLabel(cond.characteristicType || '')} {cond.operator === 'equalTo' ? '=' : cond.operator === 'lessThan' ? '<' : '>'} {formatValue(cond.value, cond.characteristicType || undefined)}</span>
                    )}
                    {cond.type === 'time' && (
                      <span>{cond.afterTime ? `After ${(() => { try { const t = JSON.parse(cond.afterTime); return `${t.hour}:${String(t.minute).padStart(2,'0')}`; } catch { return cond.afterTime; } })()}` : ''}{cond.beforeTime ? `Before ${(() => { try { const t = JSON.parse(cond.beforeTime); return `${t.hour}:${String(t.minute).padStart(2,'0')}`; } catch { return cond.beforeTime; } })()}` : ''}</span>
                    )}
                    {cond.type === 'significantEvent' && (
                      <span>{cond.afterEvent ? `After ${cond.afterEvent}` : `Before ${cond.beforeEvent}`}</span>
                    )}
                    {cond.type === 'unknown' && cond.predicateFormat && (
                      <span className="text-xs text-muted-foreground">{cond.predicateFormat}</span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Actions section */}
            <div className="rounded-xl bg-muted/30 p-3 space-y-1.5">
              <div className="flex items-center gap-1">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Actions ({actions.length})</p>
                {/* Scene note — the owner's to know about, not a link holder's. */}
                {actions.length > 0 && !readOnly && (
                  <InfoButton label="About these actions" className="h-4 w-4">
                    <p>These run as a scene, which may also appear in the Apple Home app. Apple Home requires this for automations made outside it.</p>
                  </InfoButton>
                )}
              </div>
              {actions.map((action, i) => {
                const value = formatValue(action.targetValue, action.characteristicType);
                return (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="truncate font-medium">{action.accessoryName}</span>
                    <span className="text-muted-foreground whitespace-nowrap ml-2">
                      {charLabel(action.characteristicType)} {value}
                    </span>
                  </div>
                );
              })}
              {actions.length === 0 && (
                <p className="text-xs text-muted-foreground">No actions</p>
              )}
            </div>

            {/* Activation state */}
            {trigger?.activationState && trigger.activationState !== 'enabled' && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {trigger.activationState === 'disabledNoHomeHub' && 'Requires a home hub (Apple TV or HomePod)'}
                {trigger.activationState === 'disabledNoCompatibleHomeHub' && 'Requires a compatible home hub'}
                {trigger.activationState === 'disabledNoLocationServices' && 'Requires location services'}
              </p>
            )}

            {/* Last run */}
            {automation.lastFireDate && (
              <p className="text-[10px] text-muted-foreground">
                Last run {new Date(automation.lastFireDate).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
            )}
          </div>

          {/* Footer — Edit + Delete only. Dismiss is the ✕ in the corner, the
              same place as every other dialog; a second Close down here put it
              in the one spot the app never puts it. */}
          {!readOnly && <DialogFooter className="shrink-0 px-6 pb-6 pt-2 flex-row justify-end">
            <div className="flex gap-2">
              {!isReadOnlyTrigger(trigger) && (
                <Button variant="outline" size="sm" onClick={onEdit}>
                  <Pencil className="h-3.5 w-3.5 mr-1" />
                  Edit
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => relayCannotEdit ? setViewOnlyOpen(true) : setDeleteConfirm(true)}
              >
                <Trash2 className="h-3.5 w-3.5 mr-1" />
                Delete
              </Button>
            </div>
          </DialogFooter>}
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteConfirm} onOpenChange={setDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete automation?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove "{automation.name}" from HomeKit. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {viewOnlyOpen && (
        <ViewOnlyHomeDialog open onOpenChange={setViewOnlyOpen} homeId={automation.homeId} subject="automation" />
      )}
    </>
  );
}

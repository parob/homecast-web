import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useQuery, useMutation } from '@apollo/client/react';
import { toast } from 'sonner';
import { isCommunity } from '@/lib/config';
import { GET_MY_ENROLLMENTS } from '@/lib/graphql/queries';
import { CANCEL_CLOUD_MANAGED_ENROLLMENT } from '@/lib/graphql/mutations';
import type { HomeKitHome, MyCloudManagedEnrollmentsResponse } from '@/lib/graphql/types';
import { enrollmentMatchesHome } from '@/lib/homes-list';
import { SettingsCard, SettingsGroup, SettingsRow, useSettingsLayout } from '../kit';

/**
 * The active cloud-managed enrollment backing this home, if the signed-in user
 * owns one. The overview reads it for the relay's invite email; the removal
 * below needs it to cancel. Both ask the same Apollo query, so it is one fetch.
 */
export function useCloudEnrollment(home: Pick<HomeKitHome, 'id' | 'name' | 'isCloudManaged'>) {
  const isCloudManaged = home.isCloudManaged === true;
  const { data } = useQuery<MyCloudManagedEnrollmentsResponse>(GET_MY_ENROLLMENTS, {
    skip: !isCloudManaged || isCommunity,
    fetchPolicy: 'cache-and-network',
  });
  if (!isCloudManaged) return undefined;
  return (data?.myCloudManagedEnrollments || []).find(
    e => e.status === 'active' && enrollmentMatchesHome(e, home),
  );
}

/**
 * Remove this home from the cloud relay — the one destructive action on the
 * home's page, so it is the last group on it, after every setting. Only the
 * enrollment's owner sees it; for anyone else there is no group at all.
 */
export function RemoveFromCloudRelay({
  home,
  onRemoved,
}: {
  home: HomeKitHome;
  onRemoved?: () => void;
}) {
  const { phone } = useSettingsLayout();
  const cloudEnrollment = useCloudEnrollment(home);
  const [cancelEnrollment] = useMutation(CANCEL_CLOUD_MANAGED_ENROLLMENT);
  const [removingRelay, setRemovingRelay] = useState(false);
  const handleRemoveFromCloudRelay = async () => {
    if (!cloudEnrollment) return;
    setRemovingRelay(true);
    try {
      await cancelEnrollment({ variables: { enrollmentId: cloudEnrollment.id } });
      toast.success(`${home.name} removed from Homecast Cloud`);
      onRemoved?.();
    } catch {
      toast.error('Failed to remove home from Homecast Cloud');
    } finally {
      setRemovingRelay(false);
    }
  };

  if (!cloudEnrollment) return null;

  const dialog = (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {phone ? (
          // On a phone the way out is a row of its own in red, as iOS writes
          // one; what it costs is in the question the row asks.
          <button
            type="button"
            disabled={removingRelay}
            data-testid="remove-from-cloud-row"
            className="flex min-h-[3.125rem] w-full items-center px-4 py-2 text-left text-[0.9375rem] text-destructive transition-colors active:bg-muted/60 disabled:opacity-60"
          >
            {removingRelay ? 'Removing…' : 'Remove from Homecast Cloud'}
          </button>
        ) : (
          <Button variant="outline" size="sm" className="h-8 text-xs text-destructive hover:text-destructive" disabled={removingRelay}>
            {removingRelay ? 'Removing…' : 'Remove…'}
          </Button>
        )}
      </AlertDialogTrigger>
      <AlertDialogContent style={{ zIndex: 10050 }}>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove "{home.name}" from Homecast Cloud?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>
                This disconnects the home from Homecast — remote access, API, and automations
                through Homecast stop working. Your Apple Home itself is untouched, and you
                can re-enroll at any time.
              </p>
              {cloudEnrollment?.inviteEmail && (
                <p>
                  We recommend also removing Homecast from your home: in the Apple Home app,
                  open <strong>Home Settings</strong>, tap{' '}
                  <strong className="font-mono text-xs">{cloudEnrollment.inviteEmail}</strong>{' '}
                  and choose <strong>Remove</strong>.
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => { void handleRemoveFromCloudRelay(); }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  if (phone) {
    return (
      <section id="remove" data-settings-group="remove">
        <SettingsCard>{dialog}</SettingsCard>
      </section>
    );
  }

  return (
    <SettingsGroup id="remove" title="Remove">
      <SettingsRow
        title="Remove from Homecast Cloud"
        info="Remote access, the API and Homecast automations stop for this home. Your Apple Home itself is untouched, and you can re-enroll at any time."
        control={dialog}
      />
    </SettingsGroup>
  );
}

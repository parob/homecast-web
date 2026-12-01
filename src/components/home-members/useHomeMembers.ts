import { useCallback } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { toast } from 'sonner';
import { GET_HOME_MEMBERS } from '@/lib/graphql/queries';
import {
  INVITE_HOME_MEMBER,
  UPDATE_HOME_MEMBER_ROLE,
  REMOVE_HOME_MEMBER,
} from '@/lib/graphql/mutations';
import type {
  GetHomeMembersResponse,
  InviteHomeMemberResponse,
  UpdateHomeMemberRoleResponse,
  RemoveHomeMemberResponse,
} from '@/lib/graphql/types';
import { memberStatus } from '@/lib/home-members';

/**
 * A home's members, and the three things an owner or admin can do to them.
 *
 * One hook because the list has more than one home in the UI now — the Share
 * dialog, the home's own settings page and the summary line on the homes list —
 * and they have to agree. They share an Apollo cache entry per home, so an
 * invite sent from one is on screen in the others without a second request.
 *
 * The server refuses `homeMembers` to anyone who cannot manage the home, so a
 * caller that already knows it cannot must pass `skip`.
 */
export function useHomeMembers(homeId: string, { skip = false }: { skip?: boolean } = {}) {
  const { data, loading, error, refetch } = useQuery<GetHomeMembersResponse>(GET_HOME_MEMBERS, {
    variables: { homeId },
    skip,
    fetchPolicy: 'cache-and-network',
  });
  const [inviteMut, { loading: inviting }] = useMutation<InviteHomeMemberResponse>(INVITE_HOME_MEMBER);
  const [updateRoleMut, { loading: updatingRole }] = useMutation<UpdateHomeMemberRoleResponse>(UPDATE_HOME_MEMBER_ROLE);
  const [removeMut, { loading: removing }] = useMutation<RemoveHomeMemberResponse>(REMOVE_HOME_MEMBER);

  /** Resolves true when the invite went out, so the caller can close its form. */
  const invite = useCallback(async (rawEmail: string, role: string): Promise<boolean> => {
    const email = rawEmail.trim();
    if (!email) return false;
    try {
      const { data: result } = await inviteMut({ variables: { homeId, email, role } });
      if (!result?.inviteHomeMember.success) {
        toast.error(result?.inviteHomeMember.error || 'Failed to invite');
        return false;
      }
      const member = result.inviteHomeMember.member;
      const status = member ? memberStatus(member) : 'awaiting_acceptance';
      toast.success(
        status === 'active'
          ? `Added ${email}`
          : status === 'awaiting_signup'
            ? `Invited ${email} — they'll need to create a Homecast account first`
            : `Invited ${email} — waiting for them to accept`,
      );
      void refetch();
      return true;
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Failed to invite');
      return false;
    }
  }, [homeId, inviteMut, refetch]);

  const changeRole = useCallback(async (email: string, role: string) => {
    try {
      const { data: result } = await updateRoleMut({ variables: { homeId, email, role } });
      if (result?.updateHomeMemberRole.success) {
        toast.success(`Updated role for ${email}`);
        void refetch();
      } else {
        toast.error(result?.updateHomeMemberRole.error || 'Failed to update role');
      }
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Failed to update role');
    }
  }, [homeId, updateRoleMut, refetch]);

  const remove = useCallback(async (email: string) => {
    try {
      const { data: result } = await removeMut({ variables: { homeId, email } });
      if (result?.removeHomeMember.success) {
        toast.success(`Removed ${email}`);
        void refetch();
      } else {
        toast.error(result?.removeHomeMember.error || 'Failed to remove');
      }
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Failed to remove');
    }
  }, [homeId, removeMut, refetch]);

  return {
    members: data?.homeMembers ?? [],
    /** True only before the first answer; a background refresh keeps the list up. */
    loading: loading && !data,
    /** Set only when there is nothing to show — a failed refresh keeps the last list. */
    error: error && !data ? error : undefined,
    refetch,
    invite,
    inviting,
    changeRole,
    updatingRole,
    remove,
    removing,
  };
}

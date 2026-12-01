import { useQuery } from '@apollo/client/react';
import { GET_MY_ENROLLMENTS } from '@/lib/graphql/queries';
import type { MyCloudManagedEnrollmentsResponse } from '@/lib/graphql/types';
import { isCommunity } from '@/lib/config';
import { isPaidPlan } from '@/lib/plan';
import { hasCloudRelayHome } from '@/lib/cloud-relay-homes';

/**
 * Whether this account has a home on the cloud relay, read from the cache.
 *
 * `cache-first` on purpose: the dashboard keeps the enrolments fresh, and this
 * is consulted exactly when the network may be gone. Only a paying account can
 * have one, so nobody else is asked.
 */
export function useHasCloudRelayHome(accountType: string | null | undefined): boolean {
  const { data } = useQuery<MyCloudManagedEnrollmentsResponse>(GET_MY_ENROLLMENTS, {
    fetchPolicy: 'cache-first',
    skip: isCommunity || !isPaidPlan(accountType),
  });
  return hasCloudRelayHome(data?.myCloudManagedEnrollments);
}

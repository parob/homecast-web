import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { isCommunity } from '@/lib/config';
import { isNativePurchaseAvailable } from '@/lib/platform';

// Asked on its own, not with the account: a server without the field fails
// this query alone, which reads as no trial.
const GET_TRIAL_OFFER = gql`
  query GetTrialOffer {
    account { trialDays }
  }
`;

/**
 * Free days this account's first subscription starts with; 0 for none.
 *
 * The server decides, once per account. Always 0 in an App Store build, which
 * sells through StoreKit: the web's offer does not apply there and must not be
 * mentioned there.
 */
export function useTrialDays(signedIn: boolean): number {
  const { data } = useQuery<{ account: { trialDays: number } | null }>(GET_TRIAL_OFFER, {
    skip: !signedIn || isCommunity || isNativePurchaseAvailable(),
  });
  return isNativePurchaseAvailable() ? 0 : data?.account?.trialDays ?? 0;
}

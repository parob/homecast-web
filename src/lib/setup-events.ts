/**
 * Which step of setup an account reached, told to the server.
 *
 * Most people who sign up never get as far as a working home, and nothing said
 * where they stopped. Each step is a fixed name (the server's list is in
 * homecast/activation.py), kept once per account, with nothing about the home.
 *
 * Never in the way: it is sent without being waited for, and a failure, an
 * older server included, is dropped.
 */
import { gql } from '@apollo/client';
import { apolloClient } from './apollo';
import { isCommunity } from './config';
import { checkIsInMacApp, checkIsInMobileApp } from './platform';
import { isDemo } from '@/demo/mode';
import { isShare } from '@/share/mode';

export type SetupEvent =
  | 'welcome_shown' | 'welcome_closed'
  | 'chose_mac' | 'chose_hub' | 'chose_invitation' | 'opened_demo'
  | 'homekit_denied' | 'home_empty' | 'home_ready';

const RECORD_SETUP_EVENT = gql`
  mutation RecordSetupEvent($event: String!, $platform: String) {
    recordSetupEvent(event: $event, platform: $platform)
  }
`;

const SEND_MAC_SETUP_LINK = gql`
  mutation SendMacSetupLink {
    sendMacSetupLink { success error }
  }
`;

function platform(): 'android' | 'ios' | 'mac' | 'web' {
  if (checkIsInMobileApp()) {
    return (window as Window & { isHomecastAndroidApp?: boolean }).isHomecastAndroidApp ? 'android' : 'ios';
  }
  return checkIsInMacApp() ? 'mac' : 'web';
}

const sent = new Set<SetupEvent>();

export function recordSetupEvent(event: SetupEvent): void {
  if (isCommunity || isDemo || isShare || sent.has(event)) return;
  sent.add(event);
  void Promise.resolve()
    .then(() => apolloClient.mutate({
      mutation: RECORD_SETUP_EVENT,
      variables: { event, platform: platform() },
      // Some steps leave the page straight away; this lets the request finish.
      context: { fetchOptions: { keepalive: true } },
    }))
    .catch(() => { sent.delete(event); });
}

/** Email the Mac download link to the account's own address. Null when it went, else why not. */
export async function sendMacSetupLink(): Promise<string | null> {
  const failed = 'The email could not be sent. Please try again.';
  try {
    const { data } = await apolloClient.mutate<{ sendMacSetupLink: { success: boolean; error: string | null } }>({
      mutation: SEND_MAC_SETUP_LINK,
    });
    return data?.sendMacSetupLink?.success ? null : data?.sendMacSetupLink?.error || failed;
  } catch {
    return failed;
  }
}

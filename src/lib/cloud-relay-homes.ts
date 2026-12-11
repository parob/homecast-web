/**
 * Whether an account has a home on the cloud relay — the relay Homecast runs.
 *
 * The plan used to answer this: an older "Cloud" plan meant the relay was ours.
 * The paid plan now covers a relay on your own Mac as well (and is, since
 * 2026-12-11, again shown as "Cloud"), so the plan says nothing about it and
 * the only honest source is the account's cloud-relay enrolments.
 *
 * This is the account-level answer, and it is deliberately the fallback rather
 * than the truth. Per home, the server's serving fact (`kind`) and the home's
 * `isCloudManaged` flag are better — but both ride live payloads that go
 * missing in Local Mode and during a cloud outage, which is exactly when the
 * status copy has to choose between "the cloud relay" and "your relay". The
 * enrolments come from the Apollo cache and survive that window, as the
 * account type did before them (see lib/connection-chain.ts, rule 1).
 */

/** An enrolment the relay is serving: invited, accepted and matched to a home. */
const SERVING = 'active';

export function hasCloudRelayHome(
  enrollments: readonly { status: string }[] | null | undefined,
): boolean {
  return (enrollments ?? []).some(e => e.status === SERVING);
}

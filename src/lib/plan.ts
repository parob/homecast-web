/**
 * The plans an account can be on, as the server reports them in `accountType`.
 *
 * There is one paid plan, Standard. It used to be two — Standard for a relay
 * on your own Mac, Cloud for one Homecast runs — and they were merged: Standard
 * now covers either relay. Accounts that bought the old Cloud plan still report
 * `cloud` until their row is rewritten, so the two values mean the same thing
 * and nothing may branch on which one it is.
 *
 * What a paid plan does NOT tell you is where a home's relay runs. A Standard
 * customer may use their own Mac, the cloud relay, or both — ask about the
 * home (`isCloudManaged`, or the account's cloud-relay enrolments), not the plan.
 */

/** The customer-facing name of the paid plan. */
export const PAID_PLAN_NAME = 'Standard';

/** The customer-facing name of the free plan. */
export const FREE_PLAN_NAME = 'Basic';

/** Whether this account is on the paid plan. */
export function isPaidPlan(accountType: string | null | undefined): boolean {
  return accountType === 'standard' || accountType === 'cloud';
}

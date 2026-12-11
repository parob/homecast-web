/**
 * The plans an account can be on, as the server reports them in `accountType`.
 *
 * READ THIS BEFORE TOUCHING A PLAN NAME. What a person is shown and what is
 * stored are deliberately different words:
 *
 *   shown to people   stored in `accountType`   what it is
 *   "Standard"        `free`                     the free plan
 *   "Cloud"           `standard` (or `cloud`)    the paid plan
 *
 * The names were swapped on 2026-12-11: the free plan was shown as "Basic" and
 * the paid one as "Standard". The stored values, the Stripe lookup key
 * (`standard_monthly`) and the `pricing.standard` key were left alone, so in
 * code `standard` still means PAID. Never show a stored value to a person, and
 * never decide what a name means from the word: use `isPaidPlan` and the two
 * constants below.
 *
 * `cloud` as a stored value is older still: there were once two paid plans,
 * and accounts that bought the second still report it. It means the same as
 * `standard` and nothing may branch on which one it is.
 *
 * What a paid plan does NOT tell you is where a home's relay runs. A paying
 * customer may use their own Mac, the cloud relay, or both — ask about the
 * home (`isCloudManaged`, or the account's cloud-relay enrolments), not the plan.
 */

/** The customer-facing name of the paid plan. */
export const PAID_PLAN_NAME = 'Cloud';

/** The customer-facing name of the free plan. */
export const FREE_PLAN_NAME = 'Standard';

/** Whether this account is on the paid plan. */
export function isPaidPlan(accountType: string | null | undefined): boolean {
  return accountType === 'standard' || accountType === 'cloud';
}

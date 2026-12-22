/**
 * Whether a recorded run got as far as doing something.
 *
 * An automation that checks every few minutes stops at its conditions nearly
 * every time. Those runs are worth little and there are many of them, so they
 * are counted and kept apart from the ones that acted.
 */
export function runActed(trace: unknown): boolean {
  const steps = (trace as { steps?: unknown } | null)?.steps;
  return Array.isArray(steps)
    && steps.some((step) => (step as { type?: string } | null)?.type === 'action');
}

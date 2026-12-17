/**
 * What the automation editor says to Agent when it hands over.
 *
 * Both are worded the way a person would ask, naming the home or the
 * automation in full, because Agent starts with no idea what was on screen.
 */

export function describeAutomationPrompt(homeName: string | undefined, description: string): string {
  const where = homeName ? ` in ${homeName}` : '';
  return `Create a Homecast automation${where}: ${description.trim()}`;
}

export function explainFailurePrompt(run: { automationName?: string; startedAt?: string }): string {
  const name = run.automationName ? `the automation "${run.automationName}"` : 'this automation';
  const when = run.startedAt ? ` when it ran at ${new Date(run.startedAt).toLocaleString()}` : '';
  return `Why did ${name} fail${when}?`;
}

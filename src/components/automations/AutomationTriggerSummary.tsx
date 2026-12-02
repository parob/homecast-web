import type { AutomationTrigger } from '@/lib/graphql/types';
import { whenHomeKit } from './summary';

interface AutomationTriggerSummaryProps {
  trigger: AutomationTrigger;
}

/**
 * When an Apple Home automation runs, as one sentence.
 *
 * The sentence is built in `summary.ts`, the same one the Automations list
 * shows, so the list and the detail view cannot describe one trigger two ways.
 */
export function AutomationTriggerSummary({ trigger }: AutomationTriggerSummaryProps) {
  return <span>{whenHomeKit(trigger).text}</span>;
}

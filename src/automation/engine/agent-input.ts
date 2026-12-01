// The context an Agent step sends with its prompt.
//
// The prompt alone often is not enough ("is that normal?" — is what normal?),
// so the step also sends what triggered the run and the simple values earlier
// nodes produced. It is context, not a data channel: whole payloads are left
// out and the total is capped, because every byte is paid for on each call the
// Agent makes.

import type { TriggerData } from '../types/automation';

export const AGENT_INPUT_MAX_BYTES = 4096;
const MAX_STRING = 500;

type Simple = string | number | boolean | null;

function simpleValues(values: unknown): Record<string, Simple> {
  const out: Record<string, Simple> = {};
  if (!values || typeof values !== 'object' || Array.isArray(values)) return out;
  for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
    else if (typeof value === 'number' ? Number.isFinite(value) : typeof value === 'boolean' || value === null) {
      out[key] = value as Simple;
    }
  }
  return out;
}

function size(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/**
 * `{ trigger, nodes }` within the cap. When it will not fit, the oldest nodes
 * go first — the ones nearest this step are the likeliest to matter — and if
 * the trigger alone is too large, it is sent as just its type.
 */
export function buildAgentInput(
  trigger: TriggerData | undefined,
  nodeOutputs: Iterable<[string, Record<string, unknown>]>,
  maxBytes: number = AGENT_INPUT_MAX_BYTES,
): Record<string, unknown> {
  let triggerValues: Record<string, Simple> = simpleValues(trigger);
  // A webhook body or an event's data is a nested object; its simple fields
  // are the useful part, so lift those rather than drop the lot.
  if (trigger?.eventData) Object.assign(triggerValues, simpleValues(trigger.eventData));
  if (trigger?.webhookPayload) Object.assign(triggerValues, simpleValues(trigger.webhookPayload));

  const nodes: [string, Record<string, Simple>][] = [];
  for (const [nodeId, output] of nodeOutputs) {
    const values = simpleValues(output);
    if (Object.keys(values).length > 0) nodes.push([nodeId, values]);
  }

  const build = () => ({ trigger: triggerValues, nodes: Object.fromEntries(nodes) });
  while (size(build()) > maxBytes && nodes.length > 0) nodes.shift();
  if (size(build()) > maxBytes) {
    triggerValues = trigger?.triggerType ? { triggerType: trigger.triggerType } : {};
  }
  return build();
}

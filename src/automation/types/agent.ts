// What an Agent step asks for, and what comes back.
//
// An Agent step hands a prompt to Homecast Agent in the middle of an
// automation and gives its answer to the nodes after it. The Agent lives on
// the cloud server, so the step is a round trip over the relay's connection.
// This shape is the contract with `automation.agent` / `automation.agent_result`
// in homecast-cloud; change both together.

export type AgentAccess = 'read' | 'control';

/**
 * Why Agent did nothing. None of these is a fault in the automation: the
 * account is out of allowance, this step has already run too often this hour,
 * background use is switched off, there is no Agent to ask (a Community relay,
 * or the cloud link is down), or Agent itself failed.
 */
export type AgentStepSkip = 'allowance' | 'rate_limit' | 'disabled' | 'unavailable' | 'error';

export interface AgentStepRequest {
  automationId: string;
  homeId: string | undefined;
  stepId: string;
  prompt: string;
  access: AgentAccess;
  /** What triggered the run and what earlier nodes produced, for context. */
  input: Record<string, unknown>;
}

export interface AgentStepResult {
  ok: boolean;
  text: string;
  skipped: AgentStepSkip | null;
  /** How many accessories it changed. Always 0 for a step that may only read. */
  changed: number;
}

/** The answer when there is nobody to ask. */
export const AGENT_STEP_UNAVAILABLE: AgentStepResult = { ok: false, text: '', skipped: 'unavailable', changed: 0 };

const SKIPS: readonly AgentStepSkip[] = ['allowance', 'rate_limit', 'disabled', 'unavailable', 'error'];

/** Read a result off the wire, tolerating a server that sends less than it should. */
export function normaliseAgentStepResult(raw: unknown): AgentStepResult {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const skipped = SKIPS.includes(value.skipped as AgentStepSkip) ? (value.skipped as AgentStepSkip) : null;
  return {
    ok: value.ok === true,
    text: typeof value.text === 'string' ? value.text : '',
    skipped,
    changed: typeof value.changed === 'number' && Number.isFinite(value.changed) ? value.changed : 0,
  };
}

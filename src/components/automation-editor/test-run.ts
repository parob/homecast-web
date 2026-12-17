import type { ExecutionTrace } from '@/automation/types/execution';
import { getAutomationEngine } from '@/automation';
import { serverConnection } from '@/server/connection';

/**
 * Run an automation once, now, as if one of its triggers had fired.
 *
 * On a relay the engine is in this window and runs it directly. Anywhere else
 * the request goes to the relay that serves the home — by home, not by user:
 * for a cloud-managed or shared home the relay belongs to somebody else, and
 * the user-level lookup finds nothing while a healthy relay is serving that
 * very home. That is why `homeId` is part of the request.
 *
 * One function, because the step settings and the editor's header both start a
 * test and must not route it two different ways.
 */
export async function requestTestRun(request: {
  automationId: string;
  homeId: string;
  triggerData: Record<string, unknown>;
}): Promise<ExecutionTrace | null> {
  const { automationId, homeId, triggerData } = request;
  const engine = getAutomationEngine();
  if (engine) return engine.manualTrigger(automationId, { triggerData });
  const result = await serverConnection.request<{ trace: ExecutionTrace }>(
    'automation.test',
    { automationId, homeId, triggerData },
  );
  return result.trace;
}

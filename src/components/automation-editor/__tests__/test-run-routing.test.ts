/**
 * The automation.test request must carry homeId.
 *
 * The server routes a relay request one of two ways:
 *   - payload has homeId -> get_device_id_for_home(home, user)
 *   - otherwise          -> get_user_device_id(user)
 *
 * The client used to send only { automationId, triggerData }, forcing the
 * user-level lookup. That finds nothing for a cloud-managed relay, because the
 * relay Mac belongs to the operator rather than to the customer — so pressing
 * "Run Test" answered "No relay device connected" while a perfectly healthy
 * relay was serving that very home. Verified against production:
 *
 *   get_user_device_id(customer)                 -> None
 *   get_device_id_for_home(their home, customer) -> ('mac_8ca2d5a2…', 'admin')
 *
 * Same failure applies to any shared home, where the relay belongs to the
 * home's owner rather than the member running the test.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// The request itself. The editor has one Test, in its header (and at the foot
// of a phone's list); both go through this one function, so there is one place
// it can be routed wrong.
const TEST_RUN = 'src/components/automation-editor/test-run.ts';
const DIALOG = 'src/components/automation-editor/AutomationEditorDialog.tsx';

describe('automation.test routing payload', () => {
  it('sends homeId alongside automationId', () => {
    const src = readFileSync(TEST_RUN, 'utf8');
    const call = src.slice(src.indexOf("'automation.test'"));

    // The payload object immediately following the action name.
    const payload = call.slice(call.indexOf('{'), call.indexOf('}') + 1);
    expect(payload).toContain('automationId');
    expect(payload).toContain('homeId');
  });

  it('is given the home by the editor', () => {
    const src = readFileSync(DIALOG, 'utf8');
    const call = src.slice(src.indexOf('await requestTestRun({'));
    expect(call.slice(0, call.indexOf('triggerData'))).toMatch(/\bhomeId\b/);
  });
});

describe('relay-mode messaging must not pre-empt the request', () => {
  /**
   * A relay-capable Mac with relay mode switched off is the NORMAL setup for a
   * cloud-managed customer — their relay is a different machine. Short-circuiting
   * on that condition blocked the very request that would have routed correctly
   * to the managed relay, turning a working path into "Relay is turned off on
   * this Mac".
   *
   * The local-toggle hint belongs on the failure path only.
   */
  const dialog = () => readFileSync(DIALOG, 'utf8');
  const handler = () => {
    const src = dialog();
    const start = src.indexOf('const runTest = useCallback(');
    return src.slice(start, src.indexOf('await requestTestRun(', start));
  };

  it('does not branch on relay mode before attempting the request', () => {
    const request = readFileSync(TEST_RUN, 'utf8');
    expect(request.slice(0, request.indexOf("'automation.test'"))).not.toMatch(/isRelayEnabled\(\)/);
    expect(handler().length).toBeGreaterThan(0);
    expect(handler()).not.toMatch(/isRelayEnabled\(\)/);
  });

  it('explains the local toggle only after a no-relay failure', () => {
    const src = dialog();
    const start = src.indexOf('const runTest = useCallback(');
    const catchBlock = src.slice(src.indexOf('} catch (e) {', start), src.indexOf('} finally {', start));
    expect(catchBlock).toMatch(/no relay device/i);
    expect(catchBlock).toMatch(/isRelayEnabled\(\)/);
  });
});

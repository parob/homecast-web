import { afterEach, describe, expect, it, vi } from 'vitest';

import { isAgentAvailable, launchAgent, onAgentLaunch, setAgentAvailable } from '@/lib/agent-launch';

afterEach(() => setAgentAvailable(false));

describe('opening Agent from elsewhere', () => {
  it('does nothing until Agent is available', () => {
    const open = vi.fn();
    const stop = onAgentLaunch(open);
    expect(launchAgent({ text: 'Why is this on?' })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    stop();
  });

  it('hands the words to whoever owns the panel', () => {
    const open = vi.fn();
    const stop = onAgentLaunch(open);
    setAgentAvailable(true);
    expect(isAgentAvailable()).toBe(true);
    expect(launchAgent({ text: 'Why is this on?', send: true })).toBe(true);
    expect(open).toHaveBeenCalledWith({ text: 'Why is this on?', send: true });
    stop();
  });

  it('does nothing once the panel has gone', () => {
    const open = vi.fn();
    setAgentAvailable(true);
    onAgentLaunch(open)();
    expect(launchAgent({ text: 'Hello' })).toBe(false);
  });
});

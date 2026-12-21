import { describe, expect, it } from 'vitest';
import { nodeGuideUrl } from '../help/node-guide';

const GUIDE = 'https://docs.homecast.cloud/guides/automations/';

describe("a step's documentation link", () => {
  it('goes to its page, by the name the docs give it', () => {
    expect(nodeGuideUrl('device_changed')).toBe(`${GUIDE}device-changed`);
    expect(nodeGuideUrl('virtual')).toBe(`${GUIDE}set-virtual-accessory`);
  });

  it('goes to the guide for a step with no page, rather than to a missing one', () => {
    for (const type of ['error', 'device_offline', 'sticky_note', 'parallel']) expect(nodeGuideUrl(type)).toBe(GUIDE);
  });
});

import { describe, it, expect } from 'vitest';
import { hasCloudRelayHome } from '@/lib/cloud-relay-homes';

describe('hasCloudRelayHome', () => {
  it('is true once the relay is serving a home', () => {
    expect(hasCloudRelayHome([{ status: 'active' }])).toBe(true);
    expect(hasCloudRelayHome([{ status: 'cancelled' }, { status: 'active' }])).toBe(true);
  });

  it('is false while a home is only on its way, or gone', () => {
    for (const status of ['pending', 'invite_sent', 'needs_home_id', 'awaiting_relay', 'expired', 'cancelled']) {
      expect(hasCloudRelayHome([{ status }]), status).toBe(false);
    }
  });

  it('is false when nothing is known', () => {
    expect(hasCloudRelayHome([])).toBe(false);
    expect(hasCloudRelayHome(null)).toBe(false);
    expect(hasCloudRelayHome(undefined)).toBe(false);
  });
});

/**
 * Webhook trigger ids and addresses. Mirrors homecast-cloud's
 * homecast/automation_webhook.py, which serves the same path.
 */
import { describe, it, expect, vi } from 'vitest';

const configMock = vi.hoisted(() => ({ config: { isCommunity: false, apiUrl: undefined as string | undefined } }));
vi.mock('@/lib/config', () => configMock);

import {
  isWebhookId,
  newWebhookId,
  webhookEventType,
  webhookIdFromPath,
  webhookUrl,
  webhookUrlAt,
} from '@/lib/automation-webhook';

describe('webhook ids', () => {
  it('mints 128 random bits as 32 hex characters, never twice', () => {
    const a = newWebhookId();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(newWebhookId()).not.toBe(a);
  });

  it('gives an address only to an id too long to guess', () => {
    expect(isWebhookId(newWebhookId())).toBe(true);
    expect(isWebhookId('webhook-1')).toBe(false);
    expect(isWebhookId('a'.repeat(24))).toBe(true);
    expect(isWebhookId('has spaces in it, twenty-four+')).toBe(false);
    expect(isWebhookId(undefined)).toBe(false);
  });

  it('reads the id back off a request path', () => {
    const id = newWebhookId();
    expect(webhookIdFromPath(`/rest/hooks/${id}`)).toBe(id);
    expect(webhookIdFromPath(`/rest/hooks/${id}/?x=1`)).toBe(id);
    expect(webhookIdFromPath('/rest/hooks/short')).toBeNull();
    expect(webhookIdFromPath(`/rest/state/${id}`)).toBeNull();
  });

  it('builds the URL each edition serves, and the event the engine hears', () => {
    expect(webhookUrlAt('https://api.homecast.cloud/', 'abc')).toBe('https://api.homecast.cloud/rest/hooks/abc');
    expect(webhookUrlAt('http://192.168.1.5:5656', 'abc')).toBe('http://192.168.1.5:5656/rest/hooks/abc');
    expect(webhookEventType('abc')).toBe('webhook.abc');
  });

  it('gives the cloud address, and none at all when there is no origin to give', async () => {
    const id = newWebhookId();
    configMock.config.apiUrl = 'https://api.homecast.cloud';
    await expect(webhookUrl(id)).resolves.toBe(`https://api.homecast.cloud/rest/hooks/${id}`);
    await expect(webhookUrl('webhook-1')).resolves.toBeNull();
    configMock.config.apiUrl = undefined;
    await expect(webhookUrl(id)).resolves.toBeNull();
  });
});

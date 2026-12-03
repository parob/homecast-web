/**
 * Webhook trigger ids and addresses. Mirrors homecast-cloud's
 * homecast/automation_webhook.py, which serves the same path.
 */
import { describe, it, expect } from 'vitest';
import {
  isWebhookId,
  newWebhookId,
  webhookEventType,
  webhookIdFromPath,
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
});

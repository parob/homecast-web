import { describe, expect, it } from 'vitest';
import { DEMO_ONLY } from '../backend';
import { demoApi } from '../fetch';

describe('what the app fetches from the API directly, on the demo', () => {
  it("answers Agent's settings, and keeps a change to them", async () => {
    expect((await demoApi('GET', '/agent/status', null)).body).toEqual({ enabled: true });
    const before = (await demoApi('GET', '/agent/preferences', null)).body as { preferences: Record<string, boolean> };
    await demoApi('PUT', '/agent/preferences', JSON.stringify({ web_search: !before.preferences.web_search }));
    const after = (await demoApi('GET', '/agent/preferences', null)).body as { preferences: Record<string, boolean> };
    expect(after.preferences.web_search).toBe(!before.preferences.web_search);
    expect((await demoApi('GET', '/agent/homes', null)).body).toMatchObject({ homes: [{ name: 'Demo Home', owner: true }] });
    expect((await demoApi('GET', '/agent/notes', null)).body).toEqual({ notes: [] });
  });

  it('answers GraphQL posted by hand, by the operation it names', async () => {
    const answer = await demoApi('POST', '/', JSON.stringify({ operationName: 'GetMe', query: '', variables: {} }));
    expect(answer.status).toBe(200);
    expect((answer.body as { data: { me: { email: string } } }).data.me.email).toBe('alex@example.com');
  });

  it('refuses the rest in so many words, rather than failing', async () => {
    // A background upload is a file, not JSON, and there is nowhere to keep it.
    const upload = await demoApi('POST', '/rest/background', null);
    expect(upload).toEqual({ status: 403, body: { error: DEMO_ONLY } });
    expect((await demoApi('POST', '/rest/issue-report', null)).status).toBe(403);
    expect((await demoApi('GET', '/agent/unknown-route', null)).status).toBe(403);
  });
});

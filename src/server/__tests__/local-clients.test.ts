import { beforeEach, describe, expect, it } from 'vitest';
import type { Caller } from '../local-access';
import { authenticatedClients, clientsAllowed, setSignInRequired } from '../local-clients';
import { sameId } from '../../lib/collection-items';

const HOME = 'AAAAAAAA-0000-4000-8000-000000000001';
const OTHER = 'AAAAAAAA-0000-4000-8000-000000000002';
const person: Caller = { kind: 'user', id: 'u1', role: 'view', homes: null };
const app: Caller = { kind: 'app', id: 'u1', role: 'control', homes: new Map([[sameId(HOME), 'view']]) };

describe('who an update goes to', () => {
  beforeEach(() => {
    authenticatedClients.clear();
    authenticatedClients.set('person', person);
    authenticatedClients.set('app', app);
    setSignInRequired(true);
  });

  it('is everyone while sign-in is off', () => {
    setSignInRequired(false);
    expect(clientsAllowed(HOME)).toBeNull();
  });

  it('is only the connections that signed in', () => {
    authenticatedClients.clear();
    expect(clientsAllowed(HOME)).toEqual([]);
  });

  it('holds an app to its own homes, whatever case the id is in', () => {
    expect(clientsAllowed(HOME.toLowerCase())).toEqual(['person', 'app']);
    expect(clientsAllowed(OTHER)).toEqual(['person']);
  });

  it('keeps an update with no home from an app held to a list', () => {
    expect(clientsAllowed(null)).toEqual(['person']);
  });
});

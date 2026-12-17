// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({ user: { id: 'u1', name: 'Alex Morgan' } as { id: string; name: string | null } | null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: state.user }) }));

import { forgetSavedName, rememberSavedName, useAccountName } from '../useAccountName';

function Name() {
  return <span data-testid="name">{useAccountName() ?? '(none)'}</span>;
}
const shown = () => screen.getByTestId('name').textContent;

beforeEach(() => { state.user = { id: 'u1', name: 'Alex Morgan' }; forgetSavedName(); });
afterEach(cleanup);

describe('useAccountName', () => {
  it('is the name the account signed in with', () => {
    render(<Name />);
    expect(shown()).toBe('Alex Morgan');
  });

  it('follows a name just saved, everywhere it is read, without a new sign-in', () => {
    render(<><Name /><span data-testid="other"><Name /></span></>);
    act(() => rememberSavedName('u1', 'Alex M.'));
    expect(screen.getAllByTestId('name').map(node => node.textContent)).toEqual(['Alex M.', 'Alex M.']);
  });

  it('follows a name that was removed', () => {
    render(<Name />);
    act(() => rememberSavedName('u1', null));
    expect(shown()).toBe('(none)');
  });

  it("does not show one account's saved name for the next to sign in", () => {
    rememberSavedName('u1', 'Alex M.');
    state.user = { id: 'u2', name: 'Sam Lee' };
    render(<Name />);
    expect(shown()).toBe('Sam Lee');
  });

  it('is nothing when nobody is signed in', () => {
    state.user = null;
    render(<Name />);
    expect(shown()).toBe('(none)');
  });
});

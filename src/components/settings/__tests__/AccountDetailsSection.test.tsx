// @vitest-environment jsdom
//
// Settings → Account: who you are, at the head of the page, and your password
// under it (Cloud). Pinned: the name and address are shown as the page's
// subject rather than as rows under a "Profile" heading; the name can be set
// and cleared from Edit beside them; a password change needs the current
// password and a new one that passes the rules; and a refusal keeps the field
// or the dialog open with the server's reason.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { AccountDetailsView, type AccountDetailsViewProps } from '../AccountDetailsSection';
import { SettingsLayoutProvider } from '../kit';

afterEach(cleanup);

const NEW_PASSWORD = 'N3w-password!';

function setup(over: Partial<AccountDetailsViewProps> = {}) {
  const props: AccountDetailsViewProps = {
    email: 'ada@example.com',
    name: 'Ada',
    onSaveName: vi.fn().mockResolvedValue({ success: true }),
    onChangePassword: vi.fn().mockResolvedValue({ success: true }),
    ...over,
  };
  const view = render(<AccountDetailsView {...props} />);
  return { props, view };
}

describe('AccountDetailsView — name', () => {
  it('shows who is signed in at the head of the page: the name over the address', () => {
    setup({ name: 'Ada Lovelace' });
    const identity = within(screen.getByTestId('account-identity'));
    expect(identity.getByTestId('account-name').textContent).toBe('Ada Lovelace');
    expect(identity.getByTestId('account-email').textContent).toBe('ada@example.com');
    // The name comes first, and Edit is beside the two of them.
    expect(screen.getByTestId('account-identity').textContent).toBe('ALAda Lovelaceada@example.comEdit');
    expect(identity.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });

  it('is not three rows under a Profile heading any more', () => {
    setup();
    expect(screen.queryByRole('heading', { name: 'Profile' })).toBeNull();
    expect(screen.queryByText('Signed in as')).toBeNull();
    expect(screen.queryByText('Name')).toBeNull();
    // Search and old links still land on it by the group's id.
    const profile = document.querySelector('[data-settings-group="profile"]') as HTMLElement;
    expect(profile.id).toBe('profile');
    expect(profile.contains(screen.getByTestId('account-identity'))).toBe(true);
  });

  it('offers to add a name where there is none, and still says the address', () => {
    setup({ name: null });
    expect(screen.getByTestId('account-name').textContent).toBe('Add your name');
    expect(screen.getByTestId('account-email').textContent).toBe('ada@example.com');
    // Initials from the address until there is a name to take them from.
    expect(screen.getByTestId('account-identity').firstElementChild?.textContent).toBe('AD');
  });

  it('swaps the name and address for the field while editing, and back on Cancel', () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }));
    expect(screen.queryByTestId('account-identity')).toBeNull();
    expect((screen.getByLabelText(/^name$/i) as HTMLInputElement).value).toBe('Ada');
    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByLabelText(/^name$/i)).toBeNull();
    expect(screen.getByTestId('account-name').textContent).toBe('Ada');
    expect(props.onSaveName).not.toHaveBeenCalled();
  });

  it('starts an empty field for an account with no name', () => {
    setup({ name: null });
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }));
    expect((screen.getByLabelText(/^name$/i) as HTMLInputElement).value).toBe('');
  });

  it('saves an edited name and leaves edit mode', async () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }));
    fireEvent.change(screen.getByLabelText(/^name$/i), { target: { value: 'Ada Lovelace' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(screen.queryByLabelText(/^name$/i)).toBeNull());
    expect(props.onSaveName).toHaveBeenCalledWith('Ada Lovelace');
    // Back to the name and address, with Edit beside them again.
    expect(screen.getByTestId('account-identity')).toBeTruthy();
  });

  it('can clear the name', async () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }));
    fireEvent.change(screen.getByLabelText(/^name$/i), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(props.onSaveName).toHaveBeenCalledWith('   '));
  });

  it('does not offer to save an unchanged name', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }));
    expect((screen.getByRole('button', { name: /^save$/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("stays in edit mode with the server's reason when refused", async () => {
    setup({ onSaveName: vi.fn().mockResolvedValue({ success: false, error: 'Name must be 100 characters or fewer.' }) });
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }));
    fireEvent.change(screen.getByLabelText(/^name$/i), { target: { value: 'Someone' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect((await screen.findByRole('alert')).textContent).toContain('100 characters');
    expect(screen.getByLabelText(/^name$/i)).toBeTruthy();
  });
});

describe('AccountDetailsView — password', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: /^change$/i }));
  const confirm = () => screen.getByRole('button', { name: /change password/i }) as HTMLButtonElement;

  it('is the one row under the name, and stays put while the name is edited', () => {
    setup();
    const profile = within(document.querySelector('[data-settings-group="profile"]') as HTMLElement);
    expect(profile.getByText('Password')).toBeTruthy();
    expect(profile.getAllByRole('button').map(b => b.textContent)).toEqual(['Edit', 'Change']);
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }));
    expect(profile.getByText('Password')).toBeTruthy();
    expect(profile.getByRole('button', { name: /^change$/i })).toBeTruthy();
  });

  it('needs the current password and a new one that passes the rules', () => {
    setup();
    open();
    expect(confirm().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/current password/i), { target: { value: 'old-Pass1!' } });
    fireEvent.change(screen.getByLabelText(/^new password$/i), { target: { value: 'weak' } });
    expect(confirm().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^new password$/i), { target: { value: NEW_PASSWORD } });
    expect(confirm().disabled).toBe(false);
  });

  it('sends both passwords and closes on success', async () => {
    const { props } = setup();
    open();
    fireEvent.change(screen.getByLabelText(/current password/i), { target: { value: 'old-Pass1!' } });
    fireEvent.change(screen.getByLabelText(/^new password$/i), { target: { value: NEW_PASSWORD } });
    fireEvent.click(confirm());
    await waitFor(() => expect(screen.queryByLabelText(/current password/i)).toBeNull());
    expect(props.onChangePassword).toHaveBeenCalledWith('old-Pass1!', NEW_PASSWORD, false);
  });

  it('asks to sign out other devices only when that is ticked', async () => {
    const { props } = setup();
    open();
    fireEvent.change(screen.getByLabelText(/current password/i), { target: { value: 'old-Pass1!' } });
    fireEvent.change(screen.getByLabelText(/^new password$/i), { target: { value: NEW_PASSWORD } });
    fireEvent.click(screen.getByLabelText('Sign out other devices'));
    fireEvent.click(confirm());
    await waitFor(() => expect(props.onChangePassword).toHaveBeenCalledWith('old-Pass1!', NEW_PASSWORD, true));
  });

  it("keeps the dialog open with the server's reason when refused", async () => {
    setup({ onChangePassword: vi.fn().mockResolvedValue({ success: false, error: 'Your current password is not correct.' }) });
    open();
    fireEvent.change(screen.getByLabelText(/current password/i), { target: { value: 'wrong' } });
    fireEvent.change(screen.getByLabelText(/^new password$/i), { target: { value: NEW_PASSWORD } });
    fireEvent.click(confirm());
    expect((await screen.findByRole('alert')).textContent).toContain('current password is not correct');
    expect(confirm().disabled).toBe(false);
  });

  it('reports a failed request rather than hanging', async () => {
    setup({ onChangePassword: vi.fn().mockRejectedValue(new Error('Network down')) });
    open();
    fireEvent.change(screen.getByLabelText(/current password/i), { target: { value: 'old-Pass1!' } });
    fireEvent.change(screen.getByLabelText(/^new password$/i), { target: { value: NEW_PASSWORD } });
    fireEvent.click(confirm());
    expect((await screen.findByRole('alert')).textContent).toContain('Network down');
  });
});

describe('AccountDetailsView — on a phone', () => {
  function onPhone(over: Partial<AccountDetailsViewProps> = {}) {
    const props: AccountDetailsViewProps = {
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      onSaveName: vi.fn().mockResolvedValue({ success: true }),
      onChangePassword: vi.fn().mockResolvedValue({ success: true }),
      ...over,
    };
    render(
      <SettingsLayoutProvider value={{ phone: true, navigate: () => {} }}>
        <AccountDetailsView {...props} />
      </SettingsLayoutProvider>,
    );
    return props;
  }

  it('heads the page with who you are, centred, over your address', () => {
    onPhone();
    const identity = screen.getByTestId('account-identity');
    expect(within(identity).getByTestId('account-name').textContent).toBe('Ada Lovelace');
    expect(within(identity).getByTestId('account-email').textContent).toBe('ada@example.com');
    expect(identity.textContent).toContain('AL');
    expect(identity.className).toContain('items-center');
    // No Edit button beside it: the name is a row below.
    expect(within(identity).queryByRole('button')).toBeNull();
  });

  it('says the address once when there is no name yet', () => {
    onPhone({ name: null });
    expect(screen.getByTestId('account-name').textContent).toBe('ada@example.com');
    expect(screen.queryByTestId('account-email')).toBeNull();
    expect(screen.getByTestId('account-name-row').textContent).toContain('Add your name');
  });

  it('makes the name a row that opens its field in place, and saves from there', async () => {
    const props = onPhone();
    const row = screen.getByTestId('account-name-row');
    expect(row.textContent).toContain('Ada Lovelace');
    fireEvent.click(row);
    const field = screen.getByLabelText('Name') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Ada King' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(props.onSaveName).toHaveBeenCalledWith('Ada King'));
    await waitFor(() => expect(screen.getByTestId('account-name-row')).toBeTruthy());
  });

  it('makes the password a row that opens the same dialog', () => {
    onPhone();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
    fireEvent.click(screen.getByTestId('account-password-row'));
    expect(screen.getByRole('heading', { name: 'Change password' })).toBeTruthy();
  });
});

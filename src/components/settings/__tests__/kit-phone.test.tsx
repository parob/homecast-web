// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  SettingsCard, SettingsGroup, SettingsIconTile, SettingsLayoutProvider, SettingsNavRow, SettingsRow,
} from '../kit';

afterEach(cleanup);

const on = (phone: boolean, children: React.ReactNode) =>
  render(<SettingsLayoutProvider value={{ phone, navigate: () => {} }}>{children}</SettingsLayoutProvider>);

// A desktop was outlined cards on a white page until it was given the phone's
// look; the surface is now the same on both, and only the structure differs.
describe.each([['a phone', true], ['a desktop', false]])('the kit on %s', (_where, phone) => {
  it('draws a card with no outline', () => {
    on(phone, <SettingsCard><div data-testid="in" /></SettingsCard>);
    const card = screen.getByTestId('in').parentElement!;
    expect(card.className.split(/\s+/)).not.toContain('border');
    expect(card.className).toContain('rounded-2xl');
  });

  it('writes a group heading in small capitals, in line with the rows', () => {
    on(phone, <SettingsGroup title="Homes"><div /></SettingsGroup>);
    const heading = screen.getByRole('heading', { name: 'Homes' });
    expect(heading.className).toContain('uppercase');
    expect(heading.parentElement!.className).toContain('px-4');
  });

  it("starts a row's line at its words, except on an indented row", () => {
    const words = (id: string) => screen.getByTestId(id).querySelector('.min-w-0.flex-1')!.className;
    on(phone, <><SettingsRow testId="plain" title="Text size" /><SettingsRow testId="under" indent title="Request Log" /></>);
    expect(words('plain')).toContain('before:bg-card');
    expect(screen.getByTestId('plain').className).toContain('overflow-x-clip');
    expect(words('under')).not.toContain('before:bg-card');
  });
});

describe('SettingsIconTile', () => {
  it('uses a decorative outline and keeps the rail compact', () => {
    const { container } = render(<SettingsIconTile icon="notifications" size="rail" />);
    const icon = container.querySelector('svg')!;
    expect(icon.getAttribute('stroke')).toBe('currentColor');
    expect(icon.getAttribute('fill')).toBe('none');
    expect(icon.parentElement!.getAttribute('aria-hidden')).toBe('true');
    expect(icon.parentElement!.className).toContain('h-[1.375rem]');
    expect(icon.parentElement!.style.backgroundImage).toBe('');
  });

  it('also accepts a custom plan mark from the Cloud header', () => {
    render(<SettingsIconTile tone="green" size="hero"><svg data-testid="card" /></SettingsIconTile>);
    const mark = screen.getByTestId('card').parentElement!;
    expect(mark.getAttribute('data-tone')).toBe('green');
    expect(mark.className).toContain('h-[3.75rem]');
  });
});

describe('SettingsNavRow', () => {
  it('is its icon, its name, how things stand, and an arrow', () => {
    const onClick = vi.fn();
    render(<SettingsNavRow testId="row" valueTestId="value" icon="plan" label="Plan" value="Standard" onClick={onClick} />);
    const row = screen.getByTestId('row');
    expect(row.querySelector('[data-settings-icon="plan"]')).toBeTruthy();
    expect(screen.getByTestId('value').textContent).toBe('Standard');
    expect(row.querySelectorAll('svg')).toHaveLength(2);
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('as an action has its own mark, the accent colour and no arrow', () => {
    render(<SettingsNavRow testId="row" action leading={<span data-testid="mark" />} label="Add a home" onClick={() => {}} />);
    const row = screen.getByTestId('row');
    expect(row.querySelector('[data-settings-icon]')).toBeNull();
    expect(screen.getByText('Add a home').className).toContain('text-primary');
    expect(row.querySelector('svg')).toBeNull();
  });
});

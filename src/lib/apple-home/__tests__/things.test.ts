import { describe, expect, it } from 'vitest';
import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import { appleHomeKind, appleHomeValue, canShowInAppleHome, thingsToShow, valueFromAppleHome } from '../things';
import type { TileDefinition } from '../types';

const HOME = 'aaaaaaaa-0000-4000-8000-000000000001';
const guest: VirtualAccessoryDefinition = { id: 'guest', name: 'Guest Mode', homeId: HOME, type: 'input_boolean', appleHome: true };
const washing: VirtualAccessoryDefinition = { id: 'wash', name: 'Washing Finished', homeId: HOME, type: 'input_boolean', controllable: false, appleHome: true };
const mode: VirtualAccessoryDefinition = { id: 'mode', name: 'Home Mode', homeId: HOME, type: 'input_select', options: ['Home', 'Away', 'Night'], appleHome: true };
const comfort: VirtualAccessoryDefinition = { id: 'comfort', name: 'Comfort', homeId: HOME, type: 'input_number', min: 16, max: 26, step: 0.5, appleHome: true };
const note: VirtualAccessoryDefinition = { id: 'note', name: 'Last Alert', homeId: HOME, type: 'input_text', appleHome: true };
const energy: TileDefinition = { id: 'energy', name: 'Energy', homeId: HOME, kind: 'reading', appleHome: true };

describe('which virtual accessories Apple Home can show', () => {
  it('shows a switch as a switch, and one nobody may flip as a sensor', () => {
    expect(appleHomeKind(guest)).toBe('switch');
    expect(appleHomeKind(washing)).toBe('sensor');
  });

  it('shows a mode and a number, and has nothing for text, dates, timers or counts', () => {
    expect(appleHomeKind(mode)).toBe('mode');
    expect(appleHomeKind(comfort)).toBe('number');
    expect(canShowInAppleHome(note)).toBe(false);
    expect(canShowInAppleHome({ id: 't', name: 'Timer', homeId: HOME, type: 'timer' })).toBe(false);
    expect(canShowInAppleHome({ id: 'c', name: 'Count', homeId: HOME, type: 'counter' })).toBe(false);
  });

  it('has nothing for a mode with one choice or a number with no range', () => {
    expect(canShowInAppleHome({ ...mode, options: ['Only'] } as VirtualAccessoryDefinition)).toBe(false);
    expect(canShowInAppleHome({ ...comfort, max: 16 } as VirtualAccessoryDefinition)).toBe(false);
  });
});

describe('what a home shows in Apple Home', () => {
  it('lists the tiles and accessories that are switched on, tiles first', () => {
    const things = thingsToShow(HOME, [energy], [guest, washing, mode, comfort], { guest: true, mode: 'Away', comfort: 21 });
    expect(things.map((thing) => [thing.id, thing.kind])).toEqual([
      ['energy', 'tile'], ['guest', 'switch'], ['wash', 'sensor'], ['mode', 'mode'], ['comfort', 'number'],
    ]);
    expect(things[1].value).toBe(true);
    expect(things[2].value).toBe(false);
    expect(things[3]).toMatchObject({ choices: ['Home', 'Away', 'Night'], value: 1 });
    expect(things[4]).toMatchObject({ minimum: 16, maximum: 26, value: 21 });
  });

  it('leaves out what is switched off, what Apple Home cannot show, and other homes', () => {
    const off = { ...guest, appleHome: false };
    const elsewhere = { ...washing, homeId: 'bbbbbbbb-0000-4000-8000-000000000002' };
    const hiddenTile = { ...energy, id: 'hidden', appleHome: undefined };
    expect(thingsToShow(HOME, [hiddenTile], [off, elsewhere, note], {})).toEqual([]);
  });

  it('matches a home whatever case its id is written in', () => {
    expect(thingsToShow(HOME.toUpperCase(), [energy], [guest], {}).map((thing) => thing.id)).toEqual(['energy', 'guest']);
  });

  it('gives a mode with no value yet its first choice, and a number its lowest', () => {
    expect(appleHomeValue(mode, undefined)).toBe(0);
    expect(appleHomeValue(comfort, undefined)).toBe(16);
  });
});

describe('what a change made in the Apple Home app means', () => {
  it('turns a switch, a chosen mode and a moved slider into the accessory\'s own value', () => {
    expect(valueFromAppleHome(guest, true)).toBe(true);
    expect(valueFromAppleHome(mode, 2)).toBe('Night');
    expect(valueFromAppleHome(comfort, 21.2)).toBe(21);
    expect(valueFromAppleHome(comfort, 21.3)).toBe(21.5);
  });

  it('keeps a number inside its range and ignores a choice that does not exist', () => {
    expect(valueFromAppleHome(comfort, 99)).toBe(26);
    expect(valueFromAppleHome(comfort, 3)).toBe(16);
    expect(valueFromAppleHome(mode, 7)).toBeUndefined();
  });
});

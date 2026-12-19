import { describe, it, expect } from 'vitest';
import { toVirtualAccessory } from '../virtual-accessories';
import type { NumberVirtualAccessory } from '@/automation/types/automation';

const number = (over: Partial<NumberVirtualAccessory> = {}): NumberVirtualAccessory => ({
  id: 'va-number', name: 'Comfort target', homeId: 'home-1', type: 'input_number',
  min: 19, max: 21, step: 1, ...over,
} as NumberVirtualAccessory);

// A client draws the control its author chose, and a slider reading "21" has
// to say of what — so both have to travel with the accessory.
describe('a number accessory, as the relay hands it to clients', () => {
  it('carries the slider choice, the unit and the range', () => {
    const accessory = toVirtualAccessory(number({ control: 'slider', unit: '°C' }), 20);
    expect(accessory.virtualControl).toBe('slider');
    expect(accessory.virtualUnit).toBe('°C');
    expect(accessory.services[0].characteristics[0]).toMatchObject({ minValue: 19, maxValue: 21, stepValue: 1, value: 20 });
  });

  it('says nothing about a unit that was never set', () => {
    const accessory = toVirtualAccessory(number(), 20);
    expect('virtualUnit' in accessory).toBe(false);
    // What older definitions hold; clients draw it as the field.
    expect(accessory.virtualControl).toBe('stepper');
  });
});

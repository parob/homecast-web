// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';

const engine = vi.hoisted(() => ({ current: null as { hasLocation: (homeId?: string) => boolean } | null }));
vi.mock('@/automation', () => ({ getAutomationEngine: () => engine.current }));
vi.mock('../help/useNodeHelp', () => ({ useNodeHelp: () => ({ content: null, loading: false, error: null }) }));

import { NodeConfigPanel } from '../panels/NodeConfigPanel';

const show = (nodeType: string, category: string, config: Record<string, unknown>) => render(
  <MockedProvider mocks={[]}>
    <NodeConfigPanel
      node={{ id: 'n', data: { category, nodeType, label: '', icon: 'Zap', config, isConfigured: true, enabled: true } as never }}
      onUpdateData={() => {}}
      onDelete={() => {}}
    />
  </MockedProvider>,
);

afterEach(cleanup);

describe('the location note beside sunrise and sunset', () => {
  const places: [string, string, Record<string, unknown>][] = [
    ['schedule', 'trigger', { scheduleMode: 'sun' }],
    ['sun', 'condition', { after: 'sunset' }],
    ['if', 'logic', { conditionMode: 'simple', conditions: [{ kind: 'sun', accessoryId: '', characteristicType: '', operator: 'eq', sunAfter: 'sunset' }] }],
  ];
  it.each(places)('%s says what is needed', (type, category, config) => {
    engine.current = { hasLocation: () => false };
    show(type, category, config);
    expect(screen.getByTestId('sun-location-note').textContent).toContain('This relay does not know it');
  });
  it('does not claim it is missing when this is not the relay', () => {
    engine.current = null;
    show(...places[0]);
    expect(screen.getByTestId('sun-location-note').textContent).toContain('If the relay does not know it');
  });
  it('says nothing when the relay knows', () => {
    engine.current = { hasLocation: () => true };
    show(...places[0]);
    expect(screen.queryByTestId('sun-location-note')).toBeNull();
  });
});

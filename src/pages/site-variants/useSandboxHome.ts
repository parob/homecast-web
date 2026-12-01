/**
 * The demo household, as the Agent pane sees it.
 *
 * The pane beside the app is a replica — the real Agent panel is not in this
 * build yet — but the home it talks about is the one the real app in the
 * frame is showing. This reads that sandbox and writes to it, so "make the
 * bedroom ready for sleep" switches the real tiles off, and an Undo puts them
 * back. When the frame has not loaded yet it falls back to the pane's own
 * small home, so the pane is never dead.
 *
 * The frame is same-origin, which is what lets this reach in; what it reaches
 * is only `DemoSandbox`, the handful of calls the sandbox offers for the
 * purpose (src/demo/backend.ts).
 */
import { useEffect, useReducer, useRef, useState, type RefObject } from 'react';
import type { DemoSandbox } from '@/demo/backend';
import { useHomeState, type HomeState } from '@/components/marketing/landing/demos/home-state';
import type { AgentHome } from './AgentDemo';

/** The accessories the pane's requests act on, by their id in the fixture home. */
const BEDROOM_LIGHTS = ['acc-lr-lamp', 'acc-br-light', 'acc-ki-light', 'acc-gd-light']; // the "All Lights" group
const BLINDS = 'acc-br-blinds';
const FAN = 'acc-br-fan';
const LOCK = 'acc-fd-lock';

const isOn = (value: string | null) => value === 'true' || value === '1';

export function useSandboxHome(frame: RefObject<HTMLIFrameElement>): AgentHome {
  const fallback = useHomeState();
  const [sandbox, setSandbox] = useState<DemoSandbox | null>(null);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  // What each light was before the pane switched the group off, for Undo.
  const lightsBefore = useRef<Record<string, string | null>>({});

  // The sandbox appears once the app in the frame has connected to it.
  useEffect(() => {
    if (sandbox) return;
    const look = () => {
      try {
        const found = (frame.current?.contentWindow as (Window & { __homecastDemoSandbox?: DemoSandbox }) | null | undefined)?.__homecastDemoSandbox;
        if (found) setSandbox(found);
      } catch { /* not readable yet */ }
    };
    look();
    const timer = window.setInterval(look, 400);
    return () => window.clearInterval(timer);
  }, [frame, sandbox]);

  useEffect(() => (sandbox ? sandbox.subscribe(refresh) : undefined), [sandbox]);

  // Rebuilt on every render: it is a handful of reads, and a render is exactly
  // what a change in the sandbox causes (the subscription above).
  if (!sandbox) return fallback;
  const num = (id: string, type: string, otherwise: number) => {
    const value = Number(sandbox.get(id, type));
    return Number.isFinite(value) ? value : otherwise;
  };
  const s: HomeState = {
    ...fallback.s,
    lights: {
      on: BEDROOM_LIGHTS.some((id) => isOn(sandbox.get(id, 'power_state'))),
      brightness: num('acc-br-light', 'brightness', fallback.s.lights.brightness),
      temp: fallback.s.lights.temp,
    },
    fan: { on: isOn(sandbox.get(FAN, 'power_state')), speed: num(FAN, 'rotation_speed', 50) },
    // These blinds report how far down they are; the pane talks in how far open.
    blinds: 100 - num(BLINDS, 'current_position', 60),
    locked: isOn(sandbox.get(LOCK, 'lock_current_state')),
    kitchenLights: isOn(sandbox.get('acc-ki-light', 'power_state')),
    gardenLights: isOn(sandbox.get('acc-gd-light', 'power_state')),
  };
  const patch = (p: Partial<HomeState>) => {
    if (p.lights) {
      if (!p.lights.on) {
        lightsBefore.current = Object.fromEntries(BEDROOM_LIGHTS.map((id) => [id, sandbox.get(id, 'power_state')]));
        for (const id of BEDROOM_LIGHTS) sandbox.set(id, 'power_state', false);
      } else {
        // Back on means back as they were: a light that was off stays off.
        for (const id of BEDROOM_LIGHTS) sandbox.set(id, 'power_state', isOn(lightsBefore.current[id] ?? 'true'));
      }
      sandbox.set('acc-br-light', 'brightness', p.lights.brightness);
    }
    if (p.fan) {
      sandbox.set(FAN, 'power_state', p.fan.on);
      sandbox.set(FAN, 'rotation_speed', p.fan.speed);
    }
    if (p.blinds !== undefined) {
      sandbox.set(BLINDS, 'target_position', 100 - p.blinds);
      sandbox.set(BLINDS, 'current_position', 100 - p.blinds);
    }
    if (p.locked !== undefined) {
      sandbox.set(LOCK, 'lock_target_state', p.locked ? 1 : 0);
      sandbox.set(LOCK, 'lock_current_state', p.locked ? 1 : 0);
    }
  };
  const all = sandbox.accessories();
  const mine = all.filter((a) => a.homeId === all[0]?.homeId);
  return {
    s,
    patch,
    accessoryCount: mine.length,
    whatsOn: () => mine.filter((a) => isOn(sandbox.get(a.id, 'power_state'))).map((a) => `${a.name} in ${a.roomName}`),
  };
}

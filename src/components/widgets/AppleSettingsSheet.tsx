import React, { useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { OverlayZContext } from '@/components/shared/ExpandedOverlay';
import { DIALOG_Z, dialogElevation, topPanelElevation } from '@/lib/overlay-elevation';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import type { ExpandedAction } from './ExpandedActionMenu';
import { AppleArt } from './shared/appleArt';
import { getCharacteristic } from './types';

/** The gear, drawn for Homecast. */
const Gear = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    {[0, 45, 90, 135].map(a => <rect key={a} x="10" y="1.6" width="4" height="20.8" rx="1.4" fill="currentColor" transform={`rotate(${a} 12 12)`} />)}
    <circle cx="12" cy="12" r="5.6" fill="none" stroke="currentColor" strokeWidth="4.6" />
    <circle cx="12" cy="12" r="3.3" className="ah-gear-hole" />
  </svg>
);

const DETAILS = [
  ['manufacturer', 'Manufacturer'], ['serial_number', 'Serial Number'], ['model', 'Model'], ['firmware_revision', 'Version'],
] as const;

export interface AppleSettings {
  title: string;
  state?: React.ReactNode;
  type?: string | null;
  fallback?: React.ReactNode;
  room?: string | null;
  accessory?: HomeKitAccessory;
  /** "Add to Home View". Absent where hiding is not offered. */
  home?: { shown: boolean; onChange: () => void };
  /** What Homecast can do with it: Analytics, Edit, Share… */
  actions: ExpandedAction[];
  /** A group's accessories. */
  members?: { count: number; content: React.ReactNode };
}

const Switch = ({ label, on, onChange }: { label: string; on: boolean; onChange: () => void }) => (
  <button type="button" role="switch" aria-checked={on} className="ah-set-row" onClick={onChange}>
    <span>{label}</span><i className="ah-set-switch" aria-hidden />
  </button>
);

/**
 * The gear in an opened accessory's corner, and the settings it opens. It
 * holds what the Home app keeps there, and what Homecast adds to it.
 */
export const AppleSettingsSheet: React.FC<AppleSettings> = ({ title, state, type, fallback, room, accessory, home, actions, members }) => {
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState(DIALOG_Z);
  const details = accessory ? DETAILS.flatMap(([key, label]) => {
    const value = getCharacteristic(accessory, key)?.value;
    return value === null || value === undefined || value === '' ? [] : [{ label, value: String(value) }];
  }) : [];
  const everyday = actions.filter(a => a.icon !== 'delete');
  const destructive = actions.filter(a => a.icon === 'delete');
  if (!room && !home && !members && details.length === 0 && actions.length === 0) return null;
  // The sheet goes first: what the action opens takes its place.
  const run = (a: ExpandedAction) => { setOpen(false); a.onClick(); };

  return (
    <div className="ah-gear" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="ah-gear-button" aria-label={`More for ${title}`} aria-haspopup="dialog" data-panel-menu="" onClick={() => { setLevel(dialogElevation(topPanelElevation())); setOpen(true); }}><Gear /></button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent hideCloseButton overlayClassName="ah-sheet-scrim" className="ah-sheet ah-set" style={{ zIndex: level }}>
          <header>
            <span className="ah-set-icon"><AppleArt type={type} fallback={fallback} /></span>
            <div>
              <DialogTitle>{title}</DialogTitle>
              {state && <p>{state}</p>}
            </div>
            <button type="button" className="ah-sheet-x" aria-label="Close" onClick={() => setOpen(false)}><X aria-hidden /></button>
          </header>
          {(room || home) && (
            <section>
              {room && <div className="ah-set-row"><span>Room</span><b>{room}</b></div>}
              {home && <Switch label="Add to Home View" on={home.shown} onChange={home.onChange} />}
            </section>
          )}
          {members && (
            <>
              <h4>Accessories <span>{members.count}</span></h4>
              <OverlayZContext.Provider value={level + 2}><div className="ah-set-members">{members.content}</div></OverlayZContext.Provider>
            </>
          )}
          {everyday.length > 0 && (
            <section>
              {everyday.map(a => a.checked === undefined ? (
                <button key={a.key} type="button" className="ah-set-row" onClick={() => run(a)}>
                  <span>{a.ariaLabel ?? a.label}</span><ChevronRight aria-hidden />
                </button>
              ) : <Switch key={a.key} label={a.ariaLabel ?? a.label} on={a.checked} onChange={a.onClick} />)}
            </section>
          )}
          {details.length > 0 && (
            <section>
              {details.map(d => <div key={d.label} className="ah-set-row"><span>{d.label}</span><em>{d.value}</em></div>)}
            </section>
          )}
          {destructive.map(a => (
            <section key={a.key}>
              <button type="button" className="ah-set-row ah-set-act" onClick={() => run(a)}>{a.ariaLabel ?? a.label}</button>
            </section>
          ))}
        </DialogContent>
      </Dialog>
    </div>
  );
};

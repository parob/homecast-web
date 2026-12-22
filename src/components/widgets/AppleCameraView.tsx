import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Maximize, Minimize, PanelLeft, Pause, Play, RefreshCw, Video, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EdgeSampleSlivers } from '@/components/shared/EdgeSampleSlivers';
import { OverlayZContext, useExpandedOverlayClose } from '@/components/shared/ExpandedOverlay';
import { useHomeCameras } from '@/contexts/HomeAccessoriesContext';
import { useCameraLive } from '@/hooks/useCameraLive';
import { useCameraSnapshot } from '@/hooks/useCameraSnapshot';
import { describeLiveView } from '@/lib/camera-live';
import { describeCameraFailure, describeCaptureAge } from '@/lib/camera-snapshot';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import { DIALOG_Z } from '@/lib/overlay-elevation';
import { NATIVE_HEADER_COVER_ATTR } from '@/native/native-header';
import { ExpandedActionMenu, type ExpandedAction } from './ExpandedActionMenu';

/** Over the page and its panels, under any dialog or menu opened from here. */
const VIEW_Z = DIALOG_Z - 10;

const Grid = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
    {[2, 11].flatMap(x => [2, 11].map(y => <rect key={`${x}${y}`} x={x} y={y} width="7.5" height="7.5" rx="1.6" />))}
  </svg>
);

/** A camera's last picture, kept fresh as slowly as a tile's. */
function Still({ camera }: { camera: HomeKitAccessory }) {
  const { status } = useCameraSnapshot(camera, true, true);
  const url = status.kind === 'ready' || status.kind === 'error' ? status.dataUrl : undefined;
  return url ? <img src={url} alt="" draggable={false} /> : <Video aria-hidden />;
}

/**
 * The Home app's camera: the whole window, black, with the picture in it, the
 * other cameras beside it, and a column at the left. Theirs is a timeline of
 * recordings, which Homecast has none of; ours holds the live row and what
 * else is in the room.
 */
export const AppleCameraView: React.FC<{
  accessory: HomeKitAccessory;
  /** For the camera that was opened. */
  actions: ExpandedAction[];
  /** The room's accessories, for whichever camera is showing. */
  room: (camera: HomeKitAccessory) => React.ReactNode;
  /** One more thing to say about the opened camera, such as its battery. */
  note?: string;
}> = ({ accessory, actions, room, note }) => {
  const close = useExpandedOverlayClose();
  const others = useHomeCameras(accessory);
  const [shownId, setShownId] = useState(accessory.id);
  const shown = others.find(c => c.id === shownId) ?? accessory;
  const [column, setColumn] = useState(true);
  const [all, setAll] = useState(false);
  const [bare, setBare] = useState(false);
  const pick = (id: string) => { setShownId(id); setAll(false); };

  const live = useCameraLive(shown, !all);
  const { status, refresh, refreshing } = useCameraSnapshot(shown, !all && !live.usesLive && !live.paused);
  const still = status.kind === 'ready' || status.kind === 'error' ? status : undefined;
  const picture = live.image && (!still?.capturedAt || Date.parse(live.image.capturedAt) >= Date.parse(still.capturedAt)) ? live.image : still;
  const isLive = live.phase === 'live';
  const stopped = !!shown.camera?.stream && ['error', 'stopped'].includes(live.phase);
  const words = describeLiveView(live.phase, live.queuePosition, live.reason)
    ?? (status.kind === 'error' ? describeCameraFailure(status.failure) : undefined);

  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const age = picture?.capturedAt ? describeCaptureAge(picture.capturedAt, now) : undefined;
  const alt = `${shown.name} ${isLive ? 'live view' : 'snapshot'}`;

  return createPortal(
    <>
      <EdgeSampleSlivers dim={1} zIndex={VIEW_Z} />
      <OverlayZContext.Provider value={VIEW_Z + 2}>
        <div role="dialog" aria-label={shown.name} className="ah-cam" style={{ zIndex: VIEW_Z }}
          data-live={isLive && !all ? '' : undefined} data-column={column && !all ? '' : undefined} data-bare={bare && !all ? '' : undefined} data-single={others.length < 2 ? '' : undefined}
          {...{ [NATIVE_HEADER_COVER_ATTR]: 'true' }}
          onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          {all ? (
            <div className="ah-cam-all">
              {others.map(c => (
                <button key={c.id} type="button" onClick={() => pick(c.id)}><Still camera={c} /><span>{c.name}</span></button>
              ))}
            </div>
          ) : (
            <div className="ah-cam-stage" data-camera-preview>
              <div className="ah-cam-picture" style={{ ['--ratio' as string]: picture?.width && picture?.height ? picture.width / picture.height : 16 / 9 }}>
                {picture?.dataUrl ? <img src={picture.dataUrl} alt={alt} draggable={false} /> : null}
                {(live.phase === 'connecting' || (!picture?.dataUrl && status.kind !== 'error')) && <Loader2 className="ah-cam-wait animate-spin" aria-hidden />}
                {stopped && (
                  <button type="button" className="ah-cam-play" aria-label="Resume live view" onClick={live.resume}><Play aria-hidden /></button>
                )}
                <button type="button" className="ah-cam-round ah-cam-expand" aria-label={bare ? 'Show controls' : 'Full screen'} onClick={() => setBare(v => !v)}>
                  {bare ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
                </button>
              </div>
            </div>
          )}

          {!all && column && (
            <aside className="ah-cam-column">
              <div className="ah-cam-live" role="status">
                <i data-on={isLive ? '' : undefined} aria-hidden />
                <div><b>Live</b><p title={picture?.capturedAt}>{isLive ? 'Stream' : words ?? (age ? `Snapshot, ${age}` : 'Loading…')}</p>{note && shown.id === accessory.id && <p>{note}</p>}</div>
              </div>
              {room(shown)}
            </aside>
          )}

          {!all && others.length > 1 && (
            <div className="ah-cam-strip" role="group" aria-label="Cameras">
              {others.map(c => (
                <button key={c.id} type="button" aria-label={c.name} aria-pressed={c.id === shown.id} onClick={() => pick(c.id)}><Still camera={c} /></button>
              ))}
            </div>
          )}

          <div className="ah-cam-bar">
            <button type="button" className="ah-cam-round" aria-label="Close camera" data-camera-close onClick={() => close?.()}><X aria-hidden /></button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild plain>
                <button type="button" className="ah-cam-title" aria-label="Choose a camera" disabled={others.length < 2}>
                  <b>{all ? 'All Cameras' : shown.name}{others.length > 1 && <ChevronDown aria-hidden />}</b>
                  {!all && <span>{[shown.roomName, isLive ? 'Live' : null].filter(Boolean).join(' • ')}</span>}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent native align="start">
                {others.map(c => (
                  <DropdownMenuItem key={c.id} role="menuitemradio" aria-checked={!all && c.id === shown.id} onSelect={() => pick(c.id)}>
                    {c.name}{!all && c.id === shown.id && <Check aria-hidden className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {!all && <button type="button" className="ah-cam-round ah-cam-side" aria-label={column ? 'Hide sidebar' : 'Show sidebar'} aria-pressed={column} onClick={() => setColumn(v => !v)}><PanelLeft aria-hidden /></button>}
          </div>

          <div className="ah-cam-tools">
            {others.length > 1 && <button type="button" aria-label="All cameras" aria-pressed={all} onClick={() => setAll(v => !v)}><Grid /></button>}
            {!all && isLive && <button type="button" aria-label="Pause live view" onClick={live.pause}><Pause aria-hidden /></button>}
            {!all && stopped && <button type="button" aria-label="Resume" onClick={live.resume}><Play aria-hidden /></button>}
            {!all && !live.usesLive && !stopped && <button type="button" aria-label="Refresh snapshot" disabled={refreshing} onClick={refresh}><RefreshCw className={refreshing ? 'animate-spin' : ''} aria-hidden /></button>}
            {!all && shown.id === accessory.id && <ExpandedActionMenu actions={actions} title={shown.name} onDark />}
          </div>
        </div>
      </OverlayZContext.Provider>
    </>,
    document.body,
  );
};

import React, { memo, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Video, RefreshCw, Loader2, Play, Pause, Maximize, X, Clock3 } from 'lucide-react';
import { WidgetCard, useWidgetColors } from './WidgetCard';
import { WidgetProps, getCharacteristic } from './types';
import { useCameraSnapshot } from '@/hooks/useCameraSnapshot';
import { useCameraLive } from '@/hooks/useCameraLive';
import { useCameraFrameHeight } from '@/hooks/useCameraFrameHeight';
import { describeLiveView } from '@/lib/camera-live';
import { useHomeCamerasEnabled } from '@/hooks/useHomeCamerasEnabled';
import { useCameraTileExpansion } from '@/hooks/useCameraTileExpansion';
import { useExpandedOverlayClose, useExpandedOverlayWidth } from '@/components/shared/ExpandedOverlay';
import { useOverlayViewport } from '@/hooks/useOverlayViewport';
import { NATIVE_HEADER_COVER_ATTR } from '@/native/native-header';
import { prefersImmersiveCamera } from '@/lib/camera-viewer';
import { CameraTileFrame } from './CameraTileFrame';
import { CameraTilePreview } from './CameraTilePreview';
import { AppleCameraView } from './AppleCameraView';
import { CameraRoomRows } from './CameraRoomRows';
import { EdgeSampleSlivers } from '@/components/shared/EdgeSampleSlivers';
import { useCameraSizeCapability } from '@/hooks/useCameraSizeCapability';
import { describeCameraFailure, describeCaptureAge } from '@/lib/camera-snapshot';
import { isCommunity } from '@/lib/config';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import './camera-feed.css';

// The expanded card's own horizontal padding (px-5, both sides), which the
// image does not get to use.
const CAMERA_PANEL_PADDING_REM = 2.5;
// Narrower than this and the header wraps, pushing the close control away from
// the corner it is looked for in. Measured, not guessed: the name and subtitle
// stop wrapping at 300px with 16px text and at 380px with 20px, so the floor is
// rem and a reader with text turned up gets the wider card they need.
const CAMERA_PANEL_MIN_REM = 19;
// The narrowest the picture-first view gets: name, ⋯ and ✕ in one row.
const IMMERSIVE_MIN_WIDTH = 300;

/**
 * Header-only dismissal; camera controls stay with the preview below.
 *
 * `onImage` is the immersive layout, where the control sits on the live view
 * rather than on the card: the tile's own palette answers for a card and would
 * hand this a near-black glyph over a night-time doorway.
 */
export function CameraCloseButton({ onImage }: { onImage?: boolean } = {}) {
  const close = useExpandedOverlayClose();
  const { onDark } = useWidgetColors();
  if (!close) return null;
  const light = onImage || onDark;

  return <button type="button" aria-label="Close camera" title="Close" data-camera-close
    onClick={(e) => { e.stopPropagation(); close(); }}
    className={`flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${light ? 'text-white/90 hover:bg-white/10 focus-visible:outline-white' : 'text-slate-900/80 hover:bg-black/5 focus-visible:outline-current'}`}>
    <X className="h-5 w-5" aria-hidden="true" />
  </button>;
}

/**
 * The expanded camera: cached image first, shared live view when supported,
 * otherwise refreshed stills. Neither mode exposes device settings.
 *
 * Cloud relay only: stills are captured by the relay Mac's engine window,
 * which Community mode and iOS do not have. A camera that arrives without the
 * `camera` capability (an older relay) simply has no hero.
 */
export const CameraSnapshotHero: React.FC<{ accessory: HomeKitAccessory; expanded: boolean; immersive?: boolean }> = ({ accessory, expanded, immersive }) => {
  const live = useCameraLive(accessory, expanded);
  // Not while paused: a fresh snapshot would replace the frame the person stopped on.
  const { status, refresh, refreshing } = useCameraSnapshot(accessory, expanded && !live.usesLive && !live.paused);
  const { frameRef, maxHeight, rem } = useCameraFrameHeight(expanded);
  const snapshot = status.kind === 'ready' || status.kind === 'error' ? status : undefined;
  const latest = live.image && (!snapshot?.capturedAt || Date.parse(live.image.capturedAt) >= Date.parse(snapshot.capturedAt)) ? live.image : snapshot;
  const { dataUrl: image, capturedAt, source, width, height } = latest ?? {};
  const liveLabel = describeLiveView(live.phase, live.queuePosition, live.reason);
  const canResume = accessory.camera?.stream && ['error', 'stopped'].includes(live.phase);
  const canRefresh = !live.usesLive && !canResume;
  const portrait = !!width && !!height && height > width;
  const aspect = width && height && width > 0 && height > 0 ? width / height : 16 / 9;
  // The frame is only ever as wide as the height budget allows (see the style
  // below), so asking the panel for more than that strands the image in an
  // empty band — a 212px video centred in a 944px card on a phone held
  // sideways. Ask for what the image can actually fill, floored so the header
  // and the action row still have somewhere to live.
  const frameWidth = maxHeight === undefined ? undefined : maxHeight * aspect;
  const preferredWidth = portrait ? 560 : 960;
  // Immersive: the card IS the image, so it asks for exactly the image's width
  // — no padding to add, and no floor, because there is no header sitting in
  // the flow to be squeezed. The chrome floats on top and rides whatever width
  // the image takes.
  // Never narrower than the name, ⋯ and ✕ need across the top: a tall
  // doorbell on a short screen is drawn centred on the card's black instead.
  const requestedWidth = immersive
    ? Math.max(IMMERSIVE_MIN_WIDTH, Math.min(preferredWidth, frameWidth ?? preferredWidth))
    : Math.min(preferredWidth, Math.max(CAMERA_PANEL_MIN_REM * rem, (frameWidth ?? preferredWidth) + CAMERA_PANEL_PADDING_REM * rem));
  useExpandedOverlayWidth(expanded ? Math.round(requestedWidth) : undefined);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!expanded) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expanded]);
  const imageAge = capturedAt ? describeCaptureAge(capturedAt, now) : undefined;
  const imageAgeLabel = imageAge ? `${source === 'stream' ? 'Captured' : 'Requested'} ${imageAge}` : undefined;
  const imageAgeTitle = source === 'stream' ? `${imageAgeLabel} · ${capturedAt}`
    : `${imageAgeLabel} · ${capturedAt} — Request time; HomeKit may supply an older image.`;
  const statusLabel = liveLabel ?? (status.kind === 'error' ? describeCameraFailure(status.failure) : image ? 'Snapshot' : 'Loading…');
  const isLive = live.phase === 'live';
  const statusDot = isLive ? 'bg-white'
    : ['queued', 'connecting', 'error'].includes(live.phase) || status.kind === 'error' ? 'bg-amber-400' : 'bg-white/70';
  const [fullScreen, setFullScreen] = useState(false);
  // A picture much wider than it is tall — a panorama, a 360° camera unrolled —
  // is too short to carry the name above it and the controls below it on the
  // picture itself, so it gets a dark band for each (Rob, 2026-12-04: "make
  // sure this handles different camera sizes well").
  const wide = immersive && aspect >= 2;

  const statusRow = (
    <div data-camera-status-row className="flex h-11 min-w-0 items-center gap-2 whitespace-nowrap">
      <div className="flex h-11 min-w-0 flex-1 items-center gap-2" role="status">
        {canResume || canRefresh ? <button type="button"
          aria-label={canResume ? 'Resume live view' : 'Refresh snapshot'}
          title={canResume ? 'Resume live view' : 'Refresh snapshot'}
          disabled={!canResume && refreshing} aria-busy={!canResume && refreshing}
          onClick={(e) => { e.stopPropagation(); if (canResume) live.resume(); else refresh(); }}
          className="flex h-11 min-w-11 shrink items-center rounded-full disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
          <span className="flex h-[30px] min-w-0 items-center gap-1.5 rounded-full bg-black/45 px-3 font-semibold backdrop-blur-md">
            {canResume ? <Play className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
              : <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />}
            <span data-camera-status-label className="min-w-0 truncate" title={statusLabel}>{statusLabel}</span>
          </span>
        </button> : (
          // Live is red and says so in one word: the pill a person looks for.
          // "No audio" stays the full label, for a screen reader and the tooltip.
          <span className={`flex h-[30px] min-w-0 items-center gap-1.5 rounded-full px-3 font-semibold ${isLive ? 'bg-red-500' : 'bg-black/45 backdrop-blur-md'}`}
            title={statusLabel}>
            <span className={`camera-feed-dot h-1.5 w-1.5 shrink-0 rounded-full ${statusDot} ${isLive ? 'camera-live-dot' : ''}`} aria-hidden="true" />
            <span data-camera-status-label className="min-w-0 truncate" aria-label={statusLabel}>{isLive ? 'Live' : statusLabel}</span>
          </span>
        )}
        {!isLive && imageAge && <time dateTime={capturedAt}
          className="camera-feed-age shrink-0 items-center gap-1.5 whitespace-nowrap text-white/80"
          aria-label={imageAgeLabel} title={imageAgeTitle}>
          <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{imageAge}
        </time>}
      </div>
      {isLive && <button type="button" aria-label="Pause live view" title="Pause"
        onClick={(e) => { e.stopPropagation(); live.pause(); }}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/45 backdrop-blur-md hover:bg-black/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
      </button>}
      {image && <button type="button" aria-label="Full screen" title="Full screen" data-camera-full-screen
        onClick={(e) => { e.stopPropagation(); setFullScreen(true); }}
        className="camera-feed-wide h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/45 backdrop-blur-md hover:bg-black/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
        <Maximize className="h-4 w-4" aria-hidden="true" />
      </button>}
    </div>
  );

  return (
    <div className={`flex w-full flex-col items-center ${immersive ? 'bg-black' : ''} ${wide ? 'pt-16' : ''}`} data-camera-preview>
      <div ref={frameRef} data-camera-frame className={`camera-feed relative max-w-full shrink-0 overflow-hidden bg-black/80 ${immersive ? '' : 'rounded-xl'}`}
        style={{ width: `min(100%, calc(${maxHeight === undefined ? 'max(0px, 100dvh - 180px)' : `${maxHeight}px`} * ${aspect}))`, aspectRatio: aspect }}>
        {image ? (
          <img src={image} alt={`${accessory.name} ${live.phase === 'live' ? 'live view' : 'snapshot'}`} width={width} height={height}
            className="absolute inset-0 h-full w-full max-w-full object-contain" draggable={false} />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-white/60">
            {status.kind === 'loading' || status.kind === 'idle' ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : (
              <Video className="h-8 w-8" />
            )}
          </div>
        )}
        {/* Paused: a big play in the middle, the thing a thumb reaches for. A
            second way to the status pill's own Resume, so it is not announced
            twice. */}
        {canResume && image && <button type="button" aria-hidden="true" tabIndex={-1} data-camera-big-play
          onClick={(e) => { e.stopPropagation(); live.resume(); }}
          className="camera-feed-wide absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-lg">
          <Play className="ml-0.5 h-7 w-7 fill-current" />
        </button>}
        {!wide && (
          <div data-camera-toolbar data-camera-feed-overlay
            className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2 pb-1 pt-8 text-xs leading-4 text-white">
            {statusRow}
          </div>
        )}
      </div>
      {wide && (
        // On a short, wide picture the controls sit under it, on the card.
        <div data-camera-toolbar data-camera-feed-overlay className="camera-feed w-full px-2 pb-1 text-xs leading-4 text-white">
          {statusRow}
        </div>
      )}
      {fullScreen && image && (
        <CameraFullScreen image={image} name={accessory.name} label={isLive ? 'Live' : statusLabel} live={isLive}
          width={width} height={height} onClose={() => setFullScreen(false)} />
      )}
    </div>
  );
};

/**
 * The picture over the whole screen, black around it, kept to its own shape:
 * the view's full-screen button. Drawn in a layer above the open panel, so a
 * press on it is not read as a press outside the panel; Escape or ✕ closes it.
 */
function CameraFullScreen({ image, name, label, live, width, height, onClose }: {
  image: string; name: string; label: string; live: boolean; width?: number; height?: number; onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return createPortal(
    <>
    {/* Black to the edges, so Safari's bars are told so too. */}
    <EdgeSampleSlivers dim={1} zIndex={10080} />
    {/* This custom portal has no Radix open state. Tell iOS to move its
        native header out of the way of the camera name and exit control. */}
    <div role="dialog" aria-label={`${name}, full screen`} data-camera-full-screen-view
      {...{ [NATIVE_HEADER_COVER_ATTR]: 'true' }}
      className="fixed inset-0 z-[10080] flex items-center justify-center bg-black pointer-events-auto"
      onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <img src={image} alt={`${name} ${live ? 'live view' : 'snapshot'}`} width={width} height={height}
        className="h-full w-full object-contain" draggable={false} />
      {/* Clear of whatever owns the screen's edges: a phone's notch and home
          bar, Android's bars (Tauri sets the same variables), and in the Mac
          app the window's own controls, which sit over the page because its
          title bar is hidden — the name was drawn through them (Rob,
          2026-12-05). */}
      <div data-camera-full-screen-name className="absolute left-[calc(var(--safe-area-left,0px)+16px)] top-[calc(var(--safe-area-top,0px)+var(--mac-app-inset,0px)+12px)] text-[17px] font-semibold text-white drop-shadow">{name}</div>
      <button type="button" aria-label="Close full screen" onClick={onClose} autoFocus
        className="absolute right-[calc(var(--safe-area-right,0px)+12px)] top-[calc(var(--safe-area-top,0px)+var(--mac-app-inset,0px)+4px)] flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md">
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
      <span className={`absolute bottom-[calc(var(--safe-area-bottom,0px)+16px)] left-[calc(var(--safe-area-left,0px)+16px)] flex h-[30px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white ${live ? 'bg-red-500' : 'bg-black/45'}`}>
        {live && <span className="camera-live-dot h-1.5 w-1.5 rounded-full bg-white" aria-hidden="true" />}{label}
      </span>
    </div>
    </>,
    document.body,
  );
}

export const CameraWidget: React.FC<WidgetProps> = memo(({
  accessory,
  onToggle,
  onSlider,
  getEffectiveValue,
  onSetValue,
  disabled,
  compact,
  expanded,
  onExpandToggle,
  onDebug,

  iconStyle,


  editMode,
  editModeType,
  isHiddenUi,
  homeName,
  disableTooltip,
  onRemove,
  removeLabel,
  onHide,
  hideLabel,
  isHidden,
  showHiddenItems,
  onShare,
  locationSubtitle,
  size,
  sizeOptions,
  onSizeChange,
  onSizeCapability,
}) => {
  // Motion sensor
  const motionChar = getCharacteristic(accessory, 'motion_detected');
  const motionDetected = motionChar?.value === true || motionChar?.value === 'true';

  // Stills come from the cloud relay's engine window; nothing else can
  // capture them. Three gates: cloud mode, the relay reports the capability
  // (absent on relays that predate it), and the owner switched cameras on.
  const camerasEnabled = useHomeCamerasEnabled(accessory.homeId);
  const cameraAvailable = !isCommunity && camerasEnabled && (accessory.camera?.snapshot === true || accessory.camera?.stream === true);
  // Large as soon as there is a picture; Tall only for a portrait one.
  // Derived from the snapshot rather than configured, so a camera added
  // later is covered with nothing to set up. See lib/widget-sizes.ts.
  useCameraSizeCapability(accessory, cameraAvailable, onSizeCapability);
  const showHero = !compact && cameraAvailable;
  const preview = useCameraTileExpansion({ previewAvailable: showHero, compact, expanded, onExpandToggle });
  // Subscribed only while the viewer is open, and it follows the visible
  // viewport rather than `innerHeight`, so rotating the phone — or the URL bar
  // sliding away — re-decides this rather than leaving a stacked card on a
  // screen that no longer has room for one.
  const viewport = useOverlayViewport(preview.expanded);
  // The picture is the panel, whichever way the phone is held (Rob,
  // 2026-12-04, camera view A). A phone held sideways keeps the whole card for
  // the picture; upright, the room's accessories sit under it.
  const shortScreen = preview.expanded && prefersImmersiveCamera(viewport);
  const immersive = preview.expanded;

  return (
    <CameraTileFrame preview={preview} fill={!!size && size !== 'regular'}>
    <WidgetCard
      title={accessory.name}
      // The tile says what it noticed; the open view says where it is.
      // A tile without a picture (Community, cameras off) still says what it is.
      subtitle={preview.expanded ? accessory.roomName : motionDetected ? 'Motion' : cameraAvailable ? undefined : 'Camera'}
      icon={<Video className="h-4 w-4" />}
      serviceType="camera"
      iconStyle={iconStyle}
      isOn={motionDetected}
      isReachable={accessory.isReachable}
      accessory={accessory}
      collapsedPreview={cameraAvailable ? <CameraTilePreview accessory={accessory} paused={preview.expanded || editMode || !!editModeType || isHidden || isHiddenUi} /> : undefined}
      size={size}
      sizeOptions={sizeOptions}
      onSizeChange={onSizeChange}
      compact={compact}
      expanded={preview.expanded}
      headerAction={showHero && preview.expanded ? <CameraCloseButton onImage /> : undefined}
      onExpandToggle={preview.onExpandToggle}
      onDebug={onDebug}
      heroShape="block"
      heroStack
      heroImmersive={immersive}
      appleView={showHero ? (actions) => (
        <AppleCameraView accessory={accessory} actions={actions} room={(camera) => (
          <CameraRoomRows key={camera.id}
            camera={camera} iconStyle={iconStyle} disabled={disabled}
            onToggle={onToggle} onSlider={onSlider} onSetValue={onSetValue} getEffectiveValue={getEffectiveValue}
          />
        )} />
      ) : undefined}
      hero={showHero ? <CameraSnapshotHero accessory={accessory} expanded={preview.expanded} immersive={immersive} /> : undefined}
      childrenVisible={preview.expanded && !shortScreen}



      editMode={editMode}
      editModeType={editModeType}
      isHiddenUi={isHiddenUi}
      homeName={homeName}
      disableTooltip={disableTooltip}
      onRemove={onRemove}
      removeLabel={removeLabel}
      onHide={onHide}
      hideLabel={hideLabel}
      isHidden={isHidden}
      showHiddenItems={showHiddenItems}
      onShare={onShare}
      locationSubtitle={locationSubtitle}
    >
      {showHero && preview.expanded && !shortScreen && (
        <CameraRoomRows
          camera={accessory} iconStyle={iconStyle} disabled={disabled}
          onToggle={onToggle} onSlider={onSlider} onSetValue={onSetValue} getEffectiveValue={getEffectiveValue}
        />
      )}
    </WidgetCard>
    </CameraTileFrame>
  );
});

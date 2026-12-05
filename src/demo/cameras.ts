/**
 * The demo home's cameras: pictures drawn here, in the browser, and a live view
 * that keeps drawing them.
 *
 * Rob, 2026-12-04, looking at the new camera tile and view: "i need some demo
 * cameras then". A real camera's stills come from the managed relay's engine
 * window, which the demo does not have, so each demo camera paints its own
 * scene on a canvas — a porch, a garden, a bedroom at night, a living room in
 * 360° — one of each shape the view has to handle: a doorbell's tall frame,
 * 16:9, square and a panorama. The live view repaints a few times a second,
 * with a clock and something moving, so Live reads as live.
 *
 * Nothing here is a photograph of anywhere.
 */

type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void;

interface DemoCamera {
  width: number;
  height: number;
  label: string;
  paint: Painter;
}

/** A 1×1 grey JPEG, for a browser (or a test) with no 2D canvas. */
const FALLBACK_JPEG = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** A doorbell's porch at dusk: the door, the wall light, a visitor now and then. */
const porch: Painter = (ctx, w, h, t) => {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.25);
  sky.addColorStop(0, '#1d2b4a'); sky.addColorStop(1, '#55678c');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h * 0.25);
  // Weatherboard wall.
  ctx.fillStyle = '#3b414c'; ctx.fillRect(0, h * 0.18, w, h * 0.82);
  ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 2;
  for (let y = h * 0.2; y < h * 0.8; y += h * 0.035) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  // The door.
  const dx = w * 0.3, dy = h * 0.24, dw = w * 0.4, dh = h * 0.56;
  ctx.fillStyle = '#4a2a20'; ctx.fillRect(dx - 12, dy - 12, dw + 24, dh + 12);
  ctx.fillStyle = '#7a3f2c'; ctx.fillRect(dx, dy, dw, dh);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(dx + dw * 0.12, dy + dh * 0.08, dw * 0.76, dh * 0.3);
  ctx.fillRect(dx + dw * 0.12, dy + dh * 0.5, dw * 0.76, dh * 0.4);
  ctx.fillStyle = '#d4b06a'; ctx.beginPath(); ctx.arc(dx + dw * 0.86, dy + dh * 0.52, 7, 0, Math.PI * 2); ctx.fill();
  // The wall light, with a glow that breathes a little.
  const lx = w * 0.84, ly = h * 0.36;
  const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, w * 0.42);
  glow.addColorStop(0, `rgba(255,214,140,${0.75 + 0.05 * Math.sin(t * 3)})`); glow.addColorStop(1, 'rgba(255,214,140,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffe6b0'; ctx.fillRect(lx - 14, ly - 22, 28, 44);
  // A plant, and the path.
  ctx.fillStyle = '#6b4a33'; ctx.fillRect(w * 0.06, h * 0.68, w * 0.14, h * 0.12);
  ctx.fillStyle = '#2f5a3d';
  for (const [x, y, r] of [[0.1, 0.62, 0.07], [0.16, 0.6, 0.06], [0.13, 0.55, 0.05]]) { ctx.beginPath(); ctx.arc(w * x, h * y, w * r, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#2a2a30';
  ctx.beginPath(); ctx.moveTo(w * 0.22, h); ctx.lineTo(w * 0.78, h); ctx.lineTo(w * 0.66, h * 0.8); ctx.lineTo(w * 0.34, h * 0.8); ctx.closePath(); ctx.fill();
  // Someone comes up the path for a few seconds in every twenty.
  const cycle = (t % 20) / 20;
  if (cycle < 0.4) {
    const k = cycle < 0.25 ? cycle / 0.25 : 1 - (cycle - 0.25) / 0.15;
    const s = lerp(0.5, 1.05, Math.min(1, Math.max(0, k)));
    const px = w * 0.5, base = lerp(h * 0.95, h * 1.02, k);
    ctx.fillStyle = 'rgba(18,20,28,0.95)';
    ctx.beginPath(); ctx.ellipse(px, base - h * 0.42 * s, w * 0.07 * s, h * 0.06 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(px - w * 0.17 * s, base); ctx.quadraticCurveTo(px - w * 0.15 * s, base - h * 0.33 * s, px, base - h * 0.35 * s);
    ctx.quadraticCurveTo(px + w * 0.15 * s, base - h * 0.33 * s, px + w * 0.17 * s, base); ctx.closePath(); ctx.fill();
  }
  // A doorbell's wide lens darkens toward the corners.
  const lens = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  lens.addColorStop(0, 'rgba(0,0,0,0)'); lens.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = lens; ctx.fillRect(0, 0, w, h);
};

/** A garden at sunset: lawn, fence, a tree that moves in the wind, a shed. */
const garden: Painter = (ctx, w, h, t) => {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.55);
  sky.addColorStop(0, '#3b5b8c'); sky.addColorStop(0.7, '#e7a36b'); sky.addColorStop(1, '#f2c48d');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h * 0.55);
  ctx.fillStyle = '#2d4632';
  for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.arc(w * (i / 8), h * 0.52, w * 0.09, Math.PI, 0); ctx.fill(); }
  const lawn = ctx.createLinearGradient(0, h * 0.5, 0, h);
  lawn.addColorStop(0, '#4f7a3a'); lawn.addColorStop(1, '#2f5226');
  ctx.fillStyle = lawn; ctx.fillRect(0, h * 0.5, w, h * 0.5);
  // Fence.
  ctx.fillStyle = '#7a5a3c';
  ctx.fillRect(0, h * 0.47, w, h * 0.025); ctx.fillRect(0, h * 0.53, w, h * 0.025);
  for (let x = 0; x < w; x += w * 0.045) ctx.fillRect(x, h * 0.42, w * 0.012, h * 0.17);
  // Shed.
  ctx.fillStyle = '#5b6b5e'; ctx.fillRect(w * 0.68, h * 0.36, w * 0.2, h * 0.24);
  ctx.fillStyle = '#3b4a3f';
  ctx.beginPath(); ctx.moveTo(w * 0.66, h * 0.37); ctx.lineTo(w * 0.78, h * 0.27); ctx.lineTo(w * 0.9, h * 0.37); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#2b332d'; ctx.fillRect(w * 0.75, h * 0.45, w * 0.06, h * 0.15);
  // A tree, swaying.
  const sway = Math.sin(t * 1.3) * w * 0.008;
  ctx.fillStyle = '#4b3424'; ctx.fillRect(w * 0.23, h * 0.36, w * 0.025, h * 0.34);
  ctx.fillStyle = '#3a6a34';
  for (const [x, y, r] of [[0.24, 0.3, 0.09], [0.19, 0.36, 0.07], [0.29, 0.36, 0.07], [0.24, 0.22, 0.06]]) {
    ctx.beginPath(); ctx.arc(w * x + sway * (1.4 - y), h * y, w * r, 0, Math.PI * 2); ctx.fill();
  }
  // A bird crossing now and then.
  const bx = ((t * 0.08) % 1.4 - 0.2) * w;
  ctx.strokeStyle = '#2b2b33'; ctx.lineWidth = 2.5; ctx.beginPath();
  ctx.moveTo(bx - 9, h * 0.16 + Math.sin(t * 9) * 3); ctx.lineTo(bx, h * 0.17); ctx.lineTo(bx + 9, h * 0.16 + Math.sin(t * 9) * 3); ctx.stroke();
};

/** A bedroom at night, in the green-grey of infrared: a cot, a turning mobile, a night light. */
const nursery: Painter = (ctx, w, h, t) => {
  ctx.fillStyle = '#26302a'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1d2520'; ctx.fillRect(0, h * 0.7, w, h * 0.3);
  // Night light glow.
  const g = ctx.createRadialGradient(w * 0.82, h * 0.62, 4, w * 0.82, h * 0.62, w * 0.35);
  g.addColorStop(0, 'rgba(190,230,200,0.55)'); g.addColorStop(1, 'rgba(190,230,200,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#cfe9d4'; ctx.beginPath(); ctx.arc(w * 0.82, h * 0.62, w * 0.025, 0, Math.PI * 2); ctx.fill();
  // The cot.
  ctx.strokeStyle = '#8fa595'; ctx.lineWidth = 5;
  ctx.strokeRect(w * 0.16, h * 0.42, w * 0.5, h * 0.36);
  ctx.lineWidth = 3;
  for (let x = w * 0.19; x < w * 0.66; x += w * 0.04) { ctx.beginPath(); ctx.moveTo(x, h * 0.42); ctx.lineTo(x, h * 0.78); ctx.stroke(); }
  ctx.fillStyle = '#56685b'; ctx.fillRect(w * 0.17, h * 0.66, w * 0.48, h * 0.1);
  // The mobile, turning.
  ctx.strokeStyle = '#8fa595'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(w * 0.41, h * 0.08); ctx.lineTo(w * 0.41, h * 0.2); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = t * 0.7 + (i * Math.PI) / 2;
    const x = w * 0.41 + Math.cos(a) * w * 0.11, y = h * 0.24 + Math.sin(a) * h * 0.02;
    ctx.beginPath(); ctx.moveTo(w * 0.41, h * 0.2); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = '#b8cdbd'; ctx.beginPath(); ctx.arc(x, y + h * 0.03, w * 0.022, 0, Math.PI * 2); ctx.fill();
  }
  // Infrared grain.
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i < 260; i++) ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
};

/** A living room from a 360° camera, unrolled: the whole room in one long strip. */
const panorama: Painter = (ctx, w, h, t) => {
  // Ceiling and floor bow, as an unrolled 360° picture does.
  ctx.fillStyle = '#d9d2c4'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#8b6b4f';
  ctx.beginPath(); ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 16) ctx.lineTo(x, h * 0.72 + Math.cos((x / w) * Math.PI * 2) * h * 0.06);
  ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#efe9de';
  ctx.beginPath(); ctx.moveTo(0, 0);
  for (let x = 0; x <= w; x += 16) ctx.lineTo(x, h * 0.18 - Math.cos((x / w) * Math.PI * 2) * h * 0.05);
  ctx.lineTo(w, 0); ctx.closePath(); ctx.fill();
  // Windows, bright with the day.
  for (const x of [0.08, 0.6]) {
    ctx.fillStyle = '#bfe0f5'; ctx.fillRect(w * x, h * 0.28, w * 0.12, h * 0.3);
    ctx.strokeStyle = '#f7f4ee'; ctx.lineWidth = 6; ctx.strokeRect(w * x, h * 0.28, w * 0.12, h * 0.3);
    ctx.beginPath(); ctx.moveTo(w * (x + 0.06), h * 0.28); ctx.lineTo(w * (x + 0.06), h * 0.58); ctx.stroke();
  }
  // Sofa, TV, lamp.
  ctx.fillStyle = '#4b5d73';
  ctx.fillRect(w * 0.27, h * 0.5, w * 0.2, h * 0.16); ctx.fillRect(w * 0.27, h * 0.44, w * 0.2, h * 0.08);
  ctx.fillStyle = '#20242b'; ctx.fillRect(w * 0.8, h * 0.36, w * 0.13, h * 0.16);
  ctx.fillStyle = `hsl(${(t * 40) % 360} 60% 55%)`; ctx.fillRect(w * 0.805, h * 0.37, w * 0.12, h * 0.14);
  ctx.fillStyle = '#6b5a44'; ctx.fillRect(w * 0.53, h * 0.38, w * 0.006, h * 0.26);
  ctx.fillStyle = '#f2dfb5';
  ctx.beginPath(); ctx.moveTo(w * 0.515, h * 0.38); ctx.lineTo(w * 0.548, h * 0.38); ctx.lineTo(w * 0.54, h * 0.32); ctx.lineTo(w * 0.523, h * 0.32); ctx.closePath(); ctx.fill();
  // A rug.
  ctx.fillStyle = 'rgba(160,70,60,0.55)';
  ctx.beginPath(); ctx.ellipse(w * 0.4, h * 0.8, w * 0.16, h * 0.06, 0, 0, Math.PI * 2); ctx.fill();
};

/** The demo home's cameras, by accessory id. Each is a different shape on purpose. */
export const DEMO_CAMERAS: Record<string, DemoCamera> = {
  'acc-fd-camera': { width: 600, height: 800, label: 'FRONT DOOR', paint: porch },
  'acc-gd-camera': { width: 960, height: 540, label: 'GARDEN', paint: garden },
  'acc-br-camera': { width: 640, height: 640, label: 'BEDROOM', paint: nursery },
  'acc-lr-360': { width: 1280, height: 640, label: 'LIVING ROOM 360', paint: panorama },
};

const canvases = new Map<string, HTMLCanvasElement>();

/** One picture from a demo camera, now. Null for an accessory that is not one. */
export function demoCameraFrame(accessoryId: string, at = Date.now()): { jpeg: string; width: number; height: number } | null {
  const camera = DEMO_CAMERAS[accessoryId];
  if (!camera) return null;
  const { width, height } = camera;
  try {
    let canvas = canvases.get(accessoryId);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvases.set(accessoryId, canvas);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return { jpeg: FALLBACK_JPEG, width, height };
    ctx.clearRect(0, 0, width, height);
    camera.paint(ctx, width, height, at / 1000);
    // The camera's own clock, burnt into the picture as cameras do.
    const time = new Date(at).toLocaleTimeString('en-GB', { hour12: false });
    ctx.font = `${Math.round(Math.min(width, height) * 0.035)}px ui-monospace, Menlo, monospace`;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(`${camera.label}  ${time}`, Math.round(width * 0.03), Math.round(height - height * 0.03));
    const jpeg = canvas.toDataURL('image/jpeg', 0.72).split(',')[1];
    return { jpeg: jpeg?.startsWith('/9j/') ? jpeg : FALLBACK_JPEG, width, height };
  } catch {
    return { jpeg: FALLBACK_JPEG, width, height };
  }
}

/** A live view that is running, by its watch id. */
const watches = new Map<string, ReturnType<typeof setInterval>>();

/**
 * Start a live view: frames a few times a second through `send` until it is
 * stopped. Answers as the relay does, with the watch now streaming.
 */
export function startDemoLive(
  payload: { watchId?: unknown; accessoryId?: unknown; homeId?: unknown },
  send: (message: Record<string, unknown>) => void,
): Record<string, unknown> {
  const watchId = String(payload.watchId ?? '');
  const accessoryId = String(payload.accessoryId ?? '');
  const homeId = String(payload.homeId ?? '');
  stopDemoLive(watchId);
  if (!DEMO_CAMERAS[accessoryId]) return { watchId, state: 'stopped', reason: 'CAMERA_LIVE_UNSUPPORTED' };
  let seq = 0;
  const tick = () => {
    const frame = demoCameraFrame(accessoryId);
    if (!frame) return;
    send({ type: 'camera_frame', watchId, streamId: accessoryId, homeId, accessoryId, seq: ++seq, ...frame, capturedAt: new Date().toISOString() });
  };
  setTimeout(tick, 60);
  watches.set(watchId, setInterval(tick, 250));
  return { watchId, streamId: accessoryId, homeId, accessoryId, state: 'streaming' };
}

export function stopDemoLive(watchId: unknown): Record<string, unknown> {
  const id = String(watchId ?? '');
  const timer = watches.get(id);
  if (timer) clearInterval(timer);
  watches.delete(id);
  return { watchId: id, state: 'stopped', reason: 'stopped' };
}

export function keepDemoLive(watchId: unknown): Record<string, unknown> {
  const id = String(watchId ?? '');
  return watches.has(id) ? { watchId: id, state: 'streaming' } : { watchId: id, state: 'stopped', reason: 'expired' };
}

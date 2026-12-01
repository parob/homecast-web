/**
 * A picture of the page, for Agent, when it asks to see what the person sees.
 *
 * Only when the person has switched that on, and only when Agent asks. It is
 * the page as the DOM describes it (see `capturePage`), with Agent's own panel
 * left out, encoded for the one request that carries it. Nothing is kept here.
 */
import { capturePage } from '@/lib/report/capture';

export interface AgentScreenPicture {
  media_type: string;
  data: string;   // base64
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  // In pieces: one call with every byte as an argument overflows the stack on a large image.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export async function captureForAgent(): Promise<AgentScreenPicture | null> {
  const shot = await capturePage();
  if (!shot) return null;
  try {
    return { media_type: shot.blob.type || 'image/jpeg', data: await toBase64(shot.blob) };
  } finally {
    URL.revokeObjectURL(shot.previewUrl);
  }
}

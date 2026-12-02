/**
 * A share link's stand-in for the WebSocket to the server.
 *
 * `ServerWebSocket` needs very little of a socket — the same narrow surface
 * `NativeRelayWebSocket` and the demo's socket implement — so this speaks
 * that, and answers every request from the share instead of the account's
 * wire. A link holder has no account socket to open: the one real connection
 * is the share's own (`useSharedWebSocket`), whose updates arrive here as the
 * broadcasts a relay would send.
 */
import { onShareBroadcast, shareRelay } from './backend';

type Handler<E> = ((event: E) => void) | null;

const OPEN_DELAY_MS = 0;

export class ShareWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  readyState = 0;
  bufferedAmount = 0;
  onopen: Handler<Event> = null;
  onmessage: Handler<MessageEvent> = null;
  onerror: Handler<Event> = null;
  onclose: Handler<CloseEvent> = null;

  private stopListening: (() => void) | null = null;

  constructor() {
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.onopen?.(new Event('open'));
      this.deliver({ type: 'connected', serverInstanceId: 'share' });
      this.deliver({ type: 'config', payload: { webClientsListening: true } });
      this.stopListening = onShareBroadcast((message) => this.deliver(message));
    }, OPEN_DELAY_MS);
  }

  private deliver(message: unknown): void {
    if (this.readyState !== 1) return;
    this.onmessage?.({ data: JSON.stringify(message) } as MessageEvent);
  }

  send(raw: string): void {
    if (this.readyState !== 1) return;
    let message: { id?: string; type?: string; action?: string; payload?: Record<string, unknown> };
    try { message = JSON.parse(raw); } catch { return; }

    if (message.type === 'ping' || message.action === 'ping') {
      this.deliver({ type: 'pong' });
      return;
    }
    if (message.type === 'request' && message.id) {
      const { id, action } = message;
      shareRelay(action ?? '', message.payload ?? {}).then(
        (payload) => this.deliver({ id, type: 'response', action, payload }),
        // Refused the way the server refuses: an answer that says why.
        (error: unknown) => this.deliver({
          id, type: 'response', action,
          error: { code: 'SHARE_REQUEST_FAILED', message: error instanceof Error ? error.message : String(error) },
        }),
      );
    }
  }

  close(code = 1000, reason = ''): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.stopListening?.();
    this.stopListening = null;
    this.onclose?.({ code, reason, wasClean: true } as CloseEvent);
  }
}

/**
 * The demo's stand-in for the WebSocket to the server.
 *
 * `ServerWebSocket` needs very little of a socket — the same narrow surface
 * `NativeRelayWebSocket` implements — so this speaks that, and answers every
 * request from the sandbox instead of a wire. It opens, says `connected` as
 * the server does, answers pings, and passes on the sandbox's broadcasts.
 *
 * The sandbox itself is loaded on first use, so the household's data is not in
 * the bundle of anyone who never opens the demo.
 */

type Handler<E> = ((event: E) => void) | null;

const OPEN_DELAY_MS = 20;
/** A believable round trip, so controls ring as they do against a real relay. */
const ANSWER_DELAY_MS = 40;

export class DemoWebSocket {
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
      this.deliver({ type: 'connected', serverInstanceId: 'demo' });
      this.deliver({ type: 'config', payload: { webClientsListening: true } });
      void import('./backend').then(({ onDemoBroadcast }) => {
        if (this.readyState === 1) this.stopListening = onDemoBroadcast((message) => this.deliver(message));
      });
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
      void import('./backend').then(({ demoRelay }) => {
        const payload = demoRelay(action ?? '', message.payload ?? {});
        setTimeout(() => this.deliver({ id, type: 'response', action, payload }), ANSWER_DELAY_MS);
      });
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

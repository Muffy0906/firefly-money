/* GET /api/money-live: a line kept open to every device that has Money on screen (server-sent events). When one device saves the
   synced settings (features/sync.ts), the others are told at once and fetch them. Only "something changed" is sent, never a setting. */
import type { ServerResponse } from 'node:http';

export const SAVED = /^\/api\/v1\/preferences(\/money_settings)?$/;      // where Firefly keeps them; the first save goes to the plain path
const PER_DEVICE = 6, ALL = 200, BEAT = 25000;      // open lines (one per window); a beat this often keeps a reverse proxy from closing them

export class Live {
  private open = new Map<ServerResponse, { id: string, exp: number }>(); private timer: NodeJS.Timeout | undefined;
  private allowed: (id: string) => boolean;
  constructor(allowed: (id: string) => boolean) { this.allowed = allowed; }
  get size() { return this.open.size; }
  // false when there are too many already
  add(res: ServerResponse, id: string, exp: number): boolean {
    if (this.open.size >= ALL || [...this.open.values()].filter(x => x.id === id).length >= PER_DEVICE) return false;
    // Connection: close, so a server that stops isn't kept waiting for it
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', Connection: 'close', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
    res.write('retry: 3000\nevent: beat\ndata: 1\n\n');
    this.open.set(res, { id, exp }); res.on('close', () => { this.open.delete(res); if (!this.open.size) this.rest(); });
    this.timer ??= setInterval(() => this.tell('beat'), BEAT).unref();
    return true;
  }
  // To every device but the one it came from. One signed out meanwhile, or whose session ended, is let go
  tell(event: string, from = '') {
    for (const [res, { id, exp }] of this.open) {
      if (!this.allowed(id) || exp <= Date.now() / 1000) res.end();
      else if (id !== from) res.write('event: ' + event + '\ndata: 1\n\n');
    }
  }
  stop() { this.rest(); for (const res of this.open.keys()) res.end(); }
  private rest() { clearInterval(this.timer); this.timer = undefined; }
}

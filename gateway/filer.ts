/* Files new transactions by habit, also while the app is closed (the rule and the work: app/src/core/filing.ts, which the To
   do page uses too). Does nothing until it is switched on, and that switch, like the list of what was filed, is kept in Firefly.
   Looks every 15 minutes, and sooner while someone is using the app. The log says how many were filed, never which. */
import { Filer, type Filing, type Send } from '../app/src/core/filing.ts';

export const BEAT = 60000, EVERY = 15 * 60000, WHILE_USED = 5 * 60000;
export const SETTLE = 120000;      // leave a transaction alone for its first two minutes: a rule or an importer may still be filling it in

export class AutoFiler {
  private filer: Filer; private line: (text: string) => void; private now: () => number;
  private on: boolean | null = null; private last = 0; private used = false; private busy = false; private failed = ''; private timer: ReturnType<typeof setInterval> | null = null;
  constructor(send: Send, line: (text: string) => void = () => {}, now: () => number = Date.now) { this.filer = new Filer(send, now); this.line = line; this.now = now; }
  start() { this.timer = setInterval(() => void this.beat(), BEAT); this.timer.unref(); }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  seen() { this.used = true; }      // the app asked Firefly for something
  async beat(): Promise<void> {
    if (this.busy || this.on === false) return;
    const since = this.now() - this.last;
    if (this.on && since < EVERY && !(this.used && since >= WHILE_USED)) return;
    this.busy = true;
    try {
      if (this.on === null) this.on = (await this.filer.state()).on;      // just started: is it switched on?
      if (this.on) { this.last = this.now(); this.used = false; this.done(await this.filer.run(SETTLE)); }
      this.failed = '';
    } catch (e) {
      const why = (e as Error).message;
      if (why !== this.failed) this.line('Filing by habit: ' + why + '. It tries again by itself.');
      this.failed = why;
    } finally { this.busy = false; }
  }
  // A request from the app. null: not something it can ask for
  handle(b: Record<string, unknown> | null): Promise<Filing> | null { const work = this.filer.handle(b); return work && work.then(r => this.done(r)); }
  private done<T extends Filing & { filed?: number }>(r: T): T {
    this.on = r.on;
    if (r.filed) this.line('Filed ' + r.filed + ' transaction' + (r.filed === 1 ? '' : 's') + ' by habit');
    return r;
  }
}

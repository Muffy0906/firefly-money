/* Runs app/ingest.js (the Apple Pay endpoint, written for nginx's njs) unchanged: a stand-in for njs's request object whose
   subrequest() goes straight to Firefly. One implementation of the payment logic, tested once (test/ingest.test.ts). */
import type { IncomingMessage, ServerResponse } from 'node:http';

export type Firefly = (method: string, path: string, query: string, body: string) => Promise<{ status: number, text: string }>;
export async function runNjs(handler: (r: unknown) => unknown, req: IncomingMessage, res: ServerResponse, text: string, signedIn: boolean, firefly: Firefly) {
  const headersOut: Record<string, string> = {};
  const headersIn: Record<string, string | undefined> = { Authorization: req.headers.authorization, 'X-Money': req.headers['x-money'] as string | undefined };
  let done = false;
  const r = {
    method: req.method, requestText: text, headersIn, headersOut, variables: { money_session: signedIn ? '1' : '' },
    return(status: number, body?: string) { if (done) return; done = true; res.writeHead(status, headersOut); res.end(body); },
    async subrequest(uri: string, o: { method?: string, args?: string, body?: string }) {
      const i = uri.indexOf('/api/v1'); const x = await firefly(o.method || 'GET', uri.slice(i + '/api/v1'.length), o.args || '', o.body || '');
      return { status: x.status, responseText: x.text };
    },
  };
  await handler(r);
  if (!done) r.return(500, 'no answer');
}

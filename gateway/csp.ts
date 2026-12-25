/* The page's Content-Security-Policy, for the gateway and for the online demo (build.mjs). Only this server may supply scripts,
   styles, pictures and API calls, and no other site may frame the page. No inline script either: handlers in the markup are data-on*
   attributes (app/src/core/events.ts). Styles stay 'unsafe-inline' for the style="" attributes; CSS can't run script. */
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

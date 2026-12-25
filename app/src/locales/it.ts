// The Italian catalog as a script of its own (assets/js/it.js). boot.ts adds it to the page only when Italian is picked,
// so English never downloads or parses it.
import it from './it.json';
(globalThis as { MONEY_IT?: Record<string, string> }).MONEY_IT = it;

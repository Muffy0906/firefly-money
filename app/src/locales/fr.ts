// The French catalog as a script of its own (assets/js/fr.js). boot.ts adds it to the page only when French is picked,
// so English never downloads or parses it.
import fr from './fr.json';
(globalThis as { MONEY_FR?: Record<string, string> }).MONEY_FR = fr;

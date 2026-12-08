// The Traditional Chinese catalog as a script of its own (assets/js/zh-tw.js). boot.ts adds it to the page only when it is picked,
// so English never downloads or parses it.
import zh from './zh-tw.json';
(globalThis as { MONEY_ZH_TW?: Record<string, string> }).MONEY_ZH_TW = zh;

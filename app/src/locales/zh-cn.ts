// The Simplified Chinese catalog as a script of its own (assets/js/zh-cn.js). boot.ts adds it to the page only when it is picked,
// so English never downloads or parses it.
import zh from './zh-cn.json';
(globalThis as { MONEY_ZH_CN?: Record<string, string> }).MONEY_ZH_CN = zh;

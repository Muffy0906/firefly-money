// Each translation is its own script in the app (locales/es.ts, de.ts); tests load the catalogs up front
import es from '../app/src/locales/es.json';
import de from '../app/src/locales/de.json';
import it from '../app/src/locales/it.json';
import fr from '../app/src/locales/fr.json';
import zhCN from '../app/src/locales/zh-cn.json';
import zhTW from '../app/src/locales/zh-tw.json';
(globalThis as { MONEY_ZH_CN?: Record<string, string> }).MONEY_ZH_CN = zhCN;
(globalThis as { MONEY_ZH_TW?: Record<string, string> }).MONEY_ZH_TW = zhTW;
(globalThis as { MONEY_ES?: Record<string, string> }).MONEY_ES = es;
(globalThis as { MONEY_DE?: Record<string, string> }).MONEY_DE = de;
(globalThis as { MONEY_IT?: Record<string, string> }).MONEY_IT = it;
(globalThis as { MONEY_FR?: Record<string, string> }).MONEY_FR = fr;

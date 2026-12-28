// Money and units as the player wants to read them (Pause › Settings): the
// game counts in US dollars, kilometres and metres; what is shown is converted
// to the currency chosen (every currency in use in the world, at fixed
// indicative rates) and to metric or imperial units (km/h ↔ mph, km ↔ mi,
// m ↔ ft, cm ↔ in), written the way the game's language writes numbers.
import type { SupportedLanguage } from './i18n';

export type UnitSystem = 'metric' | 'imperial';

/**
 * Units of each currency for 1 US dollar (ISO 4217, the currencies in use;
 * indicative rates, fixed: the game is played offline).
 */
export const CURRENCY_RATES: Record<string, number> = {
  USD: 1, EUR: 0.87, GBP: 0.75, JPY: 146, CHF: 0.81, CAD: 1.37, AUD: 1.53, NZD: 1.67, CNY: 7.18, HKD: 7.85, TWD: 30, KRW: 1380, SGD: 1.29,
  INR: 85.5, PKR: 282, BDT: 122, LKR: 299, NPR: 136.8, BTN: 85.5, MVR: 15.4, AFN: 70, IRR: 42000, IQD: 1310, SAR: 3.75, AED: 3.6725, QAR: 3.64,
  KWD: 0.306, BHD: 0.376, OMR: 0.385, JOD: 0.709, ILS: 3.5, LBP: 89500, SYP: 13000, YER: 243, TRY: 39.5, EGP: 49.5, LYD: 5.45, TND: 2.95,
  DZD: 132, MAD: 9.1, MRU: 39.8, XOF: 571, XAF: 571, NGN: 1550, GHS: 10.5, GMD: 71, GNF: 8650, SLE: 22.7, LRD: 199, CVE: 96, STN: 21.5,
  CDF: 2850, AOA: 915, ZMW: 24, ZWG: 26.8, MWK: 1735, MZN: 63.9, MGA: 4450, MUR: 45.5, SCR: 14.4, KMF: 428, DJF: 177.7, ETB: 135, ERN: 15,
  SOS: 571, SDG: 600, SSP: 4500, KES: 129, UGX: 3600, TZS: 2650, RWF: 1420, BIF: 2950, ZAR: 18, NAD: 18, BWP: 13.6, LSL: 18, SZL: 18,
  BRL: 5.5, ARS: 1180, CLP: 950, COP: 4100, PEN: 3.6, BOB: 6.91, PYG: 7990, UYU: 40.5, VES: 110, GYD: 209, SRD: 37, MXN: 19, GTQ: 7.68,
  HNL: 26.1, NIO: 36.8, CRC: 505, PAB: 1, BZD: 2, SVC: 8.75, CUP: 24, DOP: 60, HTG: 131, JMD: 160, TTD: 6.78, BBD: 2, BSD: 1, XCD: 2.7,
  KYD: 0.833, BMD: 1, AWG: 1.79, ANG: 1.79, XCG: 1.79, FKP: 0.75, GIP: 0.75, SHP: 0.75, SEK: 9.6, NOK: 10.2, DKK: 6.48, ISK: 125,
  PLN: 3.72, CZK: 21.5, HUF: 350, RON: 4.4, BGN: 1.7, RSD: 102, BAM: 1.7, MKD: 53.6, ALL: 92, MDL: 17.2, UAH: 41.5, BYN: 3.27, RUB: 79,
  GEL: 2.72, AMD: 390, AZN: 1.7, KZT: 515, UZS: 12700, KGS: 87.4, TJS: 9.9, TMT: 3.5, MNT: 3580, THB: 32.7, VND: 26000, LAK: 21600,
  KHR: 4010, MMK: 2100, MYR: 4.25, IDR: 16300, PHP: 56.5, BND: 1.3, MOP: 8.08, KPW: 900, PGK: 4.1, FJD: 2.25, SBD: 8.35, VUV: 120,
  WST: 2.75, TOP: 2.37, XPF: 104,
};

export const DEFAULT_CURRENCY = 'USD';
export const CURRENCY_CODES = Object.keys(CURRENCY_RATES);
export const isCurrency = (c: unknown): c is string => typeof c === 'string' && Object.prototype.hasOwnProperty.call(CURRENCY_RATES, c);

const LOCALES: Record<string, string> = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', de: 'de-DE', ja: 'ja-JP' };
export const localeOf = (lang?: string) => LOCALES[lang ?? 'fr'] ?? 'fr-FR';

export const KM_PER_MILE = 1.609344;
const FT_PER_M = 3.28084;
const IN_PER_CM = 0.393701;

interface Prefs {
  currency: string;
  units: UnitSystem;
  locale: string;
}
const prefs: Prefs = { currency: DEFAULT_CURRENCY, units: 'metric', locale: 'fr-FR' };

/** What is shown from now on (App sets it from the settings, every render). */
export function setDisplayPrefs(p: { currency?: string; units?: UnitSystem; lang?: SupportedLanguage | string }) {
  if (p.currency !== undefined) prefs.currency = isCurrency(p.currency) ? p.currency : DEFAULT_CURRENCY;
  if (p.units !== undefined) prefs.units = p.units === 'imperial' ? 'imperial' : 'metric';
  if (p.lang !== undefined) prefs.locale = localeOf(p.lang);
}
/** From a game state's settings and language. */
export function prefsFromState(s: { settings?: { currency?: string; unitSystem?: UnitSystem } | null; language?: string }) {
  setDisplayPrefs({ currency: s.settings?.currency ?? DEFAULT_CURRENCY, units: s.settings?.unitSystem ?? 'metric', lang: s.language ?? 'fr' });
}

export const currentCurrency = () => prefs.currency;
export const currentUnits = () => prefs.units;
export const isImperial = () => prefs.units === 'imperial';

// --- money -------------------------------------------------------------------------------
/** Dollars → the currency shown. */
export const toCurrency = (usd: number, code = prefs.currency) => usd * (CURRENCY_RATES[code] ?? 1);
/** An amount typed or picked in the currency shown → dollars (what the game counts). */
export const fromCurrency = (v: number, code = prefs.currency) => v / (CURRENCY_RATES[code] ?? 1);

const fmtCache = new Map<string, Intl.NumberFormat>();
function nf(key: string, make: () => Intl.NumberFormat): Intl.NumberFormat {
  let f = fmtCache.get(key);
  if (!f) {
    f = make();
    fmtCache.set(key, f);
  }
  return f;
}
/** Digits after the decimal point in this currency (2 for most, 0 for the yen, 3 for the dinar of Kuwait…). */
export function currencyDigits(code = prefs.currency): number {
  try {
    return nf(`d:${code}`, () => new Intl.NumberFormat('en', { style: 'currency', currency: code })).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/**
 * An amount of the game's dollars, in the currency shown: "1 234,56 $",
 * "1 073,90 €", "180 482 ¥". `cents: false` rounds to whole units; `sign`
 * puts a + in front of a gain.
 */
export function money(usd: number, o: { cents?: boolean; sign?: boolean; code?: string } = {}): string {
  const code = o.code ?? prefs.currency;
  const v = toCurrency(Number.isFinite(usd) ? usd : 0, code);
  const digits = o.cents === false ? 0 : currencyDigits(code);
  let s: string;
  try {
    s = nf(`m:${prefs.locale}:${code}:${digits}`, () => new Intl.NumberFormat(prefs.locale, {
      style: 'currency', currency: code, currencyDisplay: displayOf(code), minimumFractionDigits: digits, maximumFractionDigits: digits,
    })).format(v);
  } catch {
    s = `${v.toFixed(digits)} ${code}`;
  }
  return o.sign && v > 0 ? `+${s}` : s;
}

/**
 * The plain "$" is the US dollar's: the other dollars (and pesos) show their
 * own sign ("$CA", "CA$", "$MX"…), never mistaken for the game's dollars.
 */
function displayOf(code: string): 'narrowSymbol' | 'symbol' {
  if (code === DEFAULT_CURRENCY) return 'narrowSymbol';
  try {
    const narrow = new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find((p) => p.type === 'currency')?.value;
    return narrow === '$' ? 'symbol' : 'narrowSymbol';
  } catch {
    return 'symbol';
  }
}

/** The currency's symbol ("$", "€", "¥", "CHF"…). */
export function currencySymbol(code = prefs.currency): string {
  try {
    const parts = new Intl.NumberFormat(prefs.locale, { style: 'currency', currency: code, currencyDisplay: displayOf(code) }).formatToParts(1);
    return parts.find((p) => p.type === 'currency')?.value ?? code;
  } catch {
    return code;
  }
}

/** The currency's name in the game's language ("euro", "yen japonais"…). */
export function currencyName(code: string, lang?: string): string {
  try {
    const dn = new Intl.DisplayNames([localeOf(lang)], { type: 'currency' });
    return dn.of(code) ?? code;
  } catch {
    return code;
  }
}

// --- units -------------------------------------------------------------------------------
const num = (v: number, digits: number) => {
  try {
    return nf(`n:${prefs.locale}:${digits}`, () => new Intl.NumberFormat(prefs.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })).format(v);
  } catch {
    return v.toFixed(digits);
  }
};

/** km/h → the speed shown (km/h or mph), as a number. */
export const speedValue = (kmh: number) => (prefs.units === 'imperial' ? kmh / KM_PER_MILE : kmh);
/** The speed shown → km/h. */
export const speedToKmh = (v: number) => (prefs.units === 'imperial' ? v * KM_PER_MILE : v);
export const speedUnit = () => (prefs.units === 'imperial' ? 'mph' : 'km/h');
/**
 * One step of the cruise control / autopilot speed (+1 / −1 in the unit
 * shown) from `kmh`: whole km/h, or whole mph (in km/h).
 */
export function stepSpeedKmh(kmh: number, delta: number, imperial = prefs.units === 'imperial'): number {
  if (!imperial) return Math.round(kmh) + delta;
  return (Math.round(kmh / KM_PER_MILE) + delta) * KM_PER_MILE;
}
/** A speed in km/h rounded to the unit shown (whole km/h or whole mph). */
export function roundSpeedKmh(kmh: number, imperial = prefs.units === 'imperial'): number {
  return imperial ? Math.round(kmh / KM_PER_MILE) * KM_PER_MILE : Math.round(kmh);
}
/** "42 km/h" / "26 mph". */
export const speed = (kmh: number, digits = 0) => `${num(speedValue(kmh), digits)} ${speedUnit()}`;

/** km → the distance shown (km or mi). */
export const distValue = (km: number) => (prefs.units === 'imperial' ? km / KM_PER_MILE : km);
export const distUnit = () => (prefs.units === 'imperial' ? 'mi' : 'km');
/** "12,3 km" / "7,6 mi". */
export const dist = (km: number, digits = 1) => `${num(distValue(km), digits)} ${distUnit()}`;

/** Metres → "25 m" / "82 ft". */
export const metres = (m: number, digits = 0) => (prefs.units === 'imperial' ? `${num(m * FT_PER_M, digits)} ft` : `${num(m, digits)} m`);
/** Centimetres → "28 cm" / "11 in". */
export const centimetres = (cm: number, digits = 0) => (prefs.units === 'imperial' ? `${num(cm * IN_PER_CM, digits)} in` : `${num(cm, digits)} cm`);

/** Degrees Celsius → "−4°" (Fahrenheit with imperial units). */
export const fmtTemp = (c: number) => {
  const v = Math.round(prefs.units === 'imperial' ? c * 1.8 + 32 : c);
  return `${v < 0 ? '−' : ''}${Math.abs(v)}°`;
};

// --- texts -------------------------------------------------------------------------------
/** A number as the texts write it: "1 234,5", "1,234.5", "12.5". */
function parseNumber(s: string): number {
  let t = s.replace(/[\s  ]/g, '');
  const comma = t.lastIndexOf(','), dot = t.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) t = comma > dot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (comma >= 0) t = /,\d{3}$/.test(t) && t.indexOf(',') !== comma ? t.replace(/,/g, '') : t.replace(',', '.');
  return Number(t);
}
const digitsOf = (s: string) => {
  const m = /[.,](\d+)$/.exec(s.replace(/[\s  ]/g, ''));
  return m ? m[1].length : 0;
};

const NUM = String.raw`(\d{1,3}(?:[   ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`;
const RE_SPEED = new RegExp(`${NUM}[ \\u00a0]?km\\/h`, 'gi');
const RE_KM = new RegExp(`${NUM}[ \\u00a0]?km(?![\\w/])`, 'gi');
const RE_M = new RegExp(`${NUM}[ \\u00a0]?m(?![\\w/²³])`, 'g');
const RE_CM = new RegExp(`${NUM}[ \\u00a0]?cm(?![\\w/])`, 'g');
const RE_MONEY = new RegExp(`([+−-]?)${NUM}[ \\u00a0]?\\$(?![A-Za-z])`, 'g');

/**
 * A text written in dollars and metric units (the game's texts, its
 * notifications), in the currency and units shown: "+120 $" → "+104,40 €",
 * "à 50 km/h" → "à 31 mph", "12,5 km" → "7,8 mi".
 */
export function localizeText(text: string): string {
  if (!text || !text.includes('$') && prefs.units === 'metric') return text;
  let out = text;
  if (text.includes('$')) {
    // (in dollars too: written the way the language writes amounts, "$50.00" / "50,00 $")
    out = out.replace(RE_MONEY, (_m, sign: string, n: string) => {
      const v = parseNumber(n);
      if (!Number.isFinite(v)) return _m;
      const cents = digitsOf(n) > 0 || v < 100;
      return `${sign}${money(v, { cents })}`;
    });
  }
  if (prefs.units === 'imperial') {
    out = out
      .replace(RE_SPEED, (_m, n: string) => speed(parseNumber(n)))
      .replace(/km\/h/gi, 'mph')
      .replace(RE_KM, (_m, n: string) => dist(parseNumber(n), Math.min(2, Math.max(1, digitsOf(n)))))
      .replace(RE_CM, (_m, n: string) => centimetres(parseNumber(n)))
      .replace(RE_M, (_m, n: string) => metres(parseNumber(n)));
  }
  return out;
}

/** The same, under names that do not clash with a component's own variables. */
export { money as fmtMoney, speed as fmtSpeed, dist as fmtDist };

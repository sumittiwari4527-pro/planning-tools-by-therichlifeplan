// What is sold where. Settings live in the database (admin → Countries); this file has the rules and defaults.

/** Add a product here and it appears on the Countries page. `only`: countries where it can be sold at all. */
export const PRODUCTS = {
  digital: { label: "Download sticker" },
  physical: { label: "Printed sticker", only: ["IN"] },
} as const satisfies Record<string, { label: string; only?: readonly string[] }>;
export type ProductId = keyof typeof PRODUCTS;
export const PRODUCT_IDS = Object.keys(PRODUCTS) as ProductId[];
export const canSell = (product: ProductId, country: string) => {
  const only: readonly string[] | undefined = "only" in PRODUCTS[product] ? (PRODUCTS[product] as { only: readonly string[] }).only : undefined;
  return !only || only.includes(country);
};

/** Currencies with two decimals only, so 100 always means 1.00. Yen, won and dinars need extra work first. */
export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "CHF", "MYR", "NZD", "QAR", "SAR", "SGD", "ZAR"] as const;

export const ELSEWHERE = "*";
export type Market = { country: string; currency: string; products: Record<ProductId, { on: boolean; price: number }>; /** May owners there turn on alerts, and WhatsApp alerts? Missing until migration 0010 has run. */ alerts?: boolean; whatsapp_alerts?: boolean; /** Price of another WhatsApp year. 0 = not sold. */ whatsapp_year?: number };

/** Used until migration 0004 has run: exactly what was sold before countries existed. */
export const DEFAULT_MARKETS: Market[] = [
  { country: "IN", currency: "INR", products: { digital: { on: true, price: 9900 }, physical: { on: true, price: 39900 } } },
  { country: ELSEWHERE, currency: "INR", products: { digital: { on: true, price: 9900 }, physical: { on: false, price: 0 } } },
];

export const marketFor = (markets: Market[], country: string) =>
  markets.find((m) => m.country === country) ?? markets.find((m) => m.country === ELSEWHERE) ?? DEFAULT_MARKETS[1];

/** Codes the browser's list knows that aren't countries today: groups, old names and test entries. */
const NOT_COUNTRIES = "AN BU CS DD DY EU EZ FX HV NH QO RH SU TP UK UN VD XA XB XX YD YU ZR ZZ".split(" ");
export const isCountry = (code: string) => /^[A-Z]{2}$/.test(code) && !NOT_COUNTRIES.includes(code) && countryName(code) !== code;

const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });
export const countryName = (code: string) => {
  if (code === ELSEWHERE) return "Everywhere else";
  try {
    return /^[A-Z]{2}$/.test(code) ? names.of(code) ?? code : "";
  } catch {
    return code;
  }
};
/** Every country, for the admin's "add a country" list. */
export const allCountries = () => {
  const out: [string, string][] = [];
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    if (isCountry(code)) out.push([code, countryName(code)]);
  }
  return out.sort((x, y) => x[1].localeCompare(y[1]));
};

/** EU, EEA, UK and Switzerland: selling digital products there usually means VAT. */
export const EUROPE = "AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK IS LI NO GB CH".split(" ");

/**
 * Number to call for medical help, by where the person scanning is standing.
 * Only countries we've checked; anywhere else the page says "your local emergency number".
 */
const EMERGENCY: Record<string, string> = {
  IN: "112", US: "911", CA: "911", MX: "911", PH: "911", GB: "999", IE: "112", HK: "999", MY: "999", QA: "999", BH: "999", BD: "999",
  AU: "000", NZ: "111", SG: "995", AE: "998", SA: "997", KW: "112", OM: "9999", ZA: "112", NP: "102", PK: "1122", KE: "112", NG: "112",
  CH: "144", NO: "113", JP: "119", KR: "119", TH: "1669", VN: "115", BR: "192",
  ...Object.fromEntries("AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IT LT LU LV MT NL PL PT RO SE SI SK IS LI".split(" ").map((c) => [c, "112"])),
};
export const emergencyNumber = (country: string): string | null => EMERGENCY[country] ?? null;

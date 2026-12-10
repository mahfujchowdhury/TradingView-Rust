/**
 * Demo calendar data.
 *
 * This is the single file that generates the calendar's sample events. To use
 * real data, replace MOCK_CALENDAR_SOURCE with a source that returns a
 * CalendarBundle for a date range. The panel reads only this module.
 */
import type {
  CalendarBundle,
  CalendarCountry,
  CalendarSource,
  DividendEvent,
  EarningsEvent,
  EconomicEvent,
  IpoEvent,
  Importance,
} from "./types";

/** Countries the picker lists, with their region. */
export const MOCK_COUNTRIES: CalendarCountry[] = [
  { code: "US", name: "USA", region: "North America" },
  { code: "CA", name: "Canada", region: "North America" },
  { code: "AT", name: "Austria", region: "Europe" },
  { code: "BE", name: "Belgium", region: "Europe" },
  { code: "BG", name: "Bulgaria", region: "Europe" },
  { code: "HR", name: "Croatia", region: "Europe" },
  { code: "CY", name: "Cyprus", region: "Europe" },
  { code: "CZ", name: "Czech Republic", region: "Europe" },
  { code: "DK", name: "Denmark", region: "Europe" },
  { code: "EE", name: "Estonia", region: "Europe" },
  { code: "EU", name: "Euro Area", region: "Europe" },
  { code: "FI", name: "Finland", region: "Europe" },
  { code: "FR", name: "France", region: "Europe" },
  { code: "DE", name: "Germany", region: "Europe" },
  { code: "GR", name: "Greece", region: "Europe" },
  { code: "HU", name: "Hungary", region: "Europe" },
  { code: "IS", name: "Iceland", region: "Europe" },
  { code: "IE", name: "Ireland", region: "Europe" },
  { code: "IT", name: "Italy", region: "Europe" },
  { code: "LV", name: "Latvia", region: "Europe" },
  { code: "LT", name: "Lithuania", region: "Europe" },
  { code: "LU", name: "Luxembourg", region: "Europe" },
  { code: "MT", name: "Malta", region: "Europe" },
  { code: "NL", name: "Netherlands", region: "Europe" },
  { code: "NO", name: "Norway", region: "Europe" },
  { code: "PL", name: "Poland", region: "Europe" },
  { code: "PT", name: "Portugal", region: "Europe" },
  { code: "RO", name: "Romania", region: "Europe" },
  { code: "RU", name: "Russia", region: "Europe" },
  { code: "SK", name: "Slovakia", region: "Europe" },
  { code: "SI", name: "Slovenia", region: "Europe" },
  { code: "ES", name: "Spain", region: "Europe" },
  { code: "SE", name: "Sweden", region: "Europe" },
  { code: "CH", name: "Switzerland", region: "Europe" },
  { code: "TR", name: "Turkey", region: "Europe" },
  { code: "UA", name: "Ukraine", region: "Europe" },
  { code: "GB", name: "United Kingdom", region: "Europe" },
  { code: "BD", name: "Bangladesh", region: "Asia" },
  { code: "CN", name: "China", region: "Asia" },
  { code: "HK", name: "Hong Kong", region: "Asia" },
  { code: "IN", name: "India", region: "Asia" },
  { code: "ID", name: "Indonesia", region: "Asia" },
  { code: "JP", name: "Japan", region: "Asia" },
  { code: "MY", name: "Malaysia", region: "Asia" },
  { code: "PK", name: "Pakistan", region: "Asia" },
  { code: "PH", name: "Philippines", region: "Asia" },
  { code: "SG", name: "Singapore", region: "Asia" },
  { code: "KR", name: "South Korea", region: "Asia" },
  { code: "LK", name: "Sri Lanka", region: "Asia" },
  { code: "TW", name: "Taiwan", region: "Asia" },
  { code: "TH", name: "Thailand", region: "Asia" },
  { code: "VN", name: "Vietnam", region: "Asia" },
  { code: "AU", name: "Australia", region: "Oceania" },
  { code: "NZ", name: "New Zealand", region: "Oceania" },
  { code: "IL", name: "Israel", region: "Middle East" },
  { code: "KW", name: "Kuwait", region: "Middle East" },
  { code: "QA", name: "Qatar", region: "Middle East" },
  { code: "SA", name: "Saudi Arabia", region: "Middle East" },
  { code: "AE", name: "United Arab Emirates", region: "Middle East" },
  { code: "EG", name: "Egypt", region: "Africa" },
  { code: "GH", name: "Ghana", region: "Africa" },
  { code: "KE", name: "Kenya", region: "Africa" },
  { code: "MA", name: "Morocco", region: "Africa" },
  { code: "NG", name: "Nigeria", region: "Africa" },
  { code: "ZA", name: "South Africa", region: "Africa" },
  { code: "AR", name: "Argentina", region: "Latin America" },
  { code: "BO", name: "Bolivia", region: "Latin America" },
  { code: "BR", name: "Brazil", region: "Latin America" },
  { code: "CL", name: "Chile", region: "Latin America" },
  { code: "CO", name: "Colombia", region: "Latin America" },
  { code: "MX", name: "Mexico", region: "Latin America" },
  { code: "PE", name: "Peru", region: "Latin America" },
  { code: "UY", name: "Uruguay", region: "Latin America" },
  { code: "VE", name: "Venezuela", region: "Latin America" },
];

/** Top 20 economies by GDP, plus the Euro Area (ECB data moves markets). */
export const G20_CODES = [
  "US", "CN", "DE", "JP", "IN", "GB", "FR", "IT", "CA", "BR", "RU", "KR", "AU", "MX", "ES", "ID", "NL", "SA", "TR", "CH", "EU",
];

export const MOCK_CATEGORIES = [
  "GDP", "Labor", "Prices", "Consumer", "Business", "Housing", "Trade", "Money", "Government", "Energy", "Other",
];

/** The category of an event from its name (the reference app's groups). */
export function categoryOf(name: string): string {
  const n = name.toLowerCase();
  if (/gdp|gross domestic/.test(n)) return "GDP";
  if (/inflation|cpi|ppi|pce|price|deflator/.test(n)) return "Prices";
  if (/unemploy|payroll|jobless|employment|jolts|job openings|wage|earnings|labor|labour|claims/.test(n)) return "Labor";
  if (/housing|building permits|home sales|mortgage|construction|house price/.test(n)) return "Housing";
  if (/rig count|crude|\boil\b|\bgas\b|energy|natural/.test(n)) return "Energy";
  if (/trade|export|import|current account/.test(n)) return "Trade";
  if (/interest rate|money supply|bond|auction|reserve|\bm2\b|loan|credit|central bank/.test(n)) return "Money";
  if (/business/.test(n) && /confidence|sentiment|optimism/.test(n)) return "Business";
  if (/consumer|retail|michigan|sentiment|spending|expectations|confidence/.test(n)) return "Consumer";
  if (/pmi|business|industrial|factory|manufactur|orders|\bism\b|zew|tankan|services|production|capacity/.test(n)) return "Business";
  if (/budget|tax|debt|government|fiscal/.test(n)) return "Government";
  return "Other";
}

/** A small deterministic generator, so the demo week is the same on every open. */
function rng(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type EventTemplate = [name: string, unit: string, base: number, importance: Importance, spread: number];

const GENERAL: EventTemplate[] = [
  ["GDP Growth Rate QoQ", "%", 0.6, 3, 0.4],
  ["GDP Growth Rate YoY", "%", 2.2, 3, 0.8],
  ["Inflation Rate YoY", "%", 3, 3, 0.9],
  ["Inflation Rate MoM", "%", 0.2, 2, 0.2],
  ["Core Inflation Rate YoY", "%", 2.7, 2, 0.5],
  ["Unemployment Rate", "%", 5, 3, 0.8],
  ["Manufacturing PMI", "", 50, 2, 1.8],
  ["Services PMI", "", 51, 2, 1.8],
  ["Retail Sales MoM", "%", 0.3, 2, 0.6],
  ["Industrial Production MoM", "%", 0.2, 1, 0.7],
  ["Balance of Trade", "B$", 2, 1, 3],
  ["Consumer Confidence", "", 100, 1, 4],
  ["Business Confidence", "", 98, 1, 3],
  ["Interest Rate Decision", "%", 3, 3, 0.15],
  ["Current Account", "B$", -3, 1, 4],
  ["Exports YoY", "%", 4, 1, 3],
  ["Imports YoY", "%", 3, 1, 3],
  ["Producer Price Inflation MoM", "%", 0.2, 1, 0.3],
  ["Building Permits MoM", "%", 0.5, 1, 3],
  ["Tax Revenue", "BARS", 20000, 1, 1500],
];

const US_EVENTS: EventTemplate[] = [
  ["Non Farm Payrolls", "K", 160, 3, 70],
  ["Unemployment Rate", "%", 4.3, 3, 0.2],
  ["Average Hourly Earnings MoM", "%", 0.3, 2, 0.1],
  ["Initial Jobless Claims", "K", 225, 2, 15],
  ["ISM Manufacturing PMI", "", 49.5, 3, 1.5],
  ["ISM Services PMI", "", 52, 3, 1.5],
  ["Michigan Consumer Sentiment Prel", "", 55, 3, 3],
  ["Michigan Consumer Expectations Prel", "", 52, 1, 3],
  ["Michigan Current Conditions Prel", "", 51, 1, 3],
  ["Michigan Inflation Expectations Prel", "%", 4, 1, 0.5],
  ["Baker Hughes Oil Rig Count", "raw0", 470, 1, 4],
  ["Baker Hughes Gas Rig Count", "raw0", 127, 1, 3],
  ["Core PCE Price Index YoY", "%", 2.9, 3, 0.2],
  ["JOLTs Job Openings", "M", 7.4, 2, 0.3],
  ["Housing Starts", "M", 1.33, 1, 0.08],
  ["Durable Goods Orders MoM", "%", 0.4, 2, 1],
  ["Existing Home Sales", "M", 4.1, 1, 0.15],
  ["Fed Interest Rate Decision", "%", 3.75, 3, 0.1],
  ["CPI YoY", "%", 3.1, 3, 0.2],
  ["PPI MoM", "%", 0.2, 2, 0.2],
  ["Factory Orders MoM", "%", 0.3, 1, 0.8],
  ["Retail Sales MoM", "%", 0.4, 3, 0.5],
];

const COUNTRY_WEIGHTS: [string, number][] = [
  ["US", 10], ["EU", 6], ["GB", 5], ["JP", 5], ["CN", 6], ["DE", 5], ["FR", 3], ["IT", 2], ["ES", 2],
  ["CA", 4], ["AU", 3], ["BR", 3], ["MX", 3], ["IN", 4], ["KR", 3], ["ID", 2], ["TR", 2], ["CH", 3],
  ["NL", 1], ["SA", 1], ["RU", 2], ["ZA", 2], ["NZ", 2], ["AR", 1], ["SG", 1], ["HK", 1], ["TW", 2],
  ["TH", 1], ["PL", 1], ["SE", 2], ["NO", 2], ["DK", 1], ["AT", 1], ["BE", 1], ["PT", 1], ["GR", 1],
  ["IE", 1], ["FI", 1], ["CZ", 1], ["HU", 1], ["IL", 1], ["AE", 1], ["EG", 1], ["NG", 1], ["CL", 1],
  ["CO", 1], ["PE", 1], ["PK", 1], ["BD", 1], ["VN", 1], ["MY", 1], ["PH", 1],
];
const WEIGHT_TOTAL = COUNTRY_WEIGHTS.reduce((a, b) => a + b[1], 0);

const TICKERS: [string, string][] = [
  ["AAPL", "Apple Inc"], ["MSFT", "Microsoft Corp"], ["NVDA", "NVIDIA Corp"], ["AMZN", "Amazon.com"],
  ["GOOGL", "Alphabet Inc"], ["META", "Meta Platforms"], ["TSLA", "Tesla Inc"], ["JPM", "JPMorgan Chase"],
  ["V", "Visa Inc"], ["UNH", "UnitedHealth Group"], ["XOM", "Exxon Mobil"], ["JNJ", "Johnson & Johnson"],
  ["WMT", "Walmart Inc"], ["PG", "Procter & Gamble"], ["HD", "Home Depot"], ["KO", "Coca-Cola Co"],
  ["PEP", "PepsiCo"], ["COST", "Costco Wholesale"], ["ABBV", "AbbVie Inc"], ["MRK", "Merck & Co"],
  ["CVX", "Chevron Corp"], ["BAC", "Bank of America"], ["ORCL", "Oracle Corp"], ["CRM", "Salesforce"],
  ["AMD", "Advanced Micro Devices"], ["NFLX", "Netflix Inc"], ["ADBE", "Adobe Inc"], ["INTC", "Intel Corp"],
  ["CSCO", "Cisco Systems"], ["T", "AT&T Inc"], ["VZ", "Verizon"], ["PFE", "Pfizer Inc"],
  ["DIS", "Walt Disney"], ["NKE", "Nike Inc"], ["MCD", "McDonald's"], ["IBM", "IBM"],
  ["GS", "Goldman Sachs"], ["CAT", "Caterpillar"], ["BA", "Boeing Co"], ["MMM", "3M Co"],
  ["LOW", "Lowe's Cos"], ["TGT", "Target Corp"], ["SBUX", "Starbucks"], ["UPS", "United Parcel Service"],
  ["MO", "Altria Group"], ["O", "Realty Income"], ["KMB", "Kimberly-Clark"], ["CL", "Colgate-Palmolive"],
  ["DE", "Deere & Co"], ["LMT", "Lockheed Martin"],
];

const pad = (n: number) => String(n).padStart(2, "0");
const parse = (key: string): Date => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const addDays = (key: string, n: number): string => {
  const d = parse(key);
  d.setUTCDate(d.getUTCDate() + n);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

function emptyBundle(): CalendarBundle {
  return { economic: [], earnings: [], dividends: [], ipo: [] };
}

/** The demo events of one UTC day. */
export function mockDay(key: string): CalendarBundle {
  const r = rng(key);
  const ri = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const nz = (s: number): number => (r() - 0.5) * 2 * s;
  const dow = parse(key).getUTCDay();
  const weekday = dow > 0 && dow < 6;
  const now = Date.now();
  const out = emptyBundle();
  const used = new Set<string>();
  const pickCountry = (): string => {
    let x = r() * WEIGHT_TOTAL;
    for (const [c, w] of COUNTRY_WEIGHTS) {
      x -= w;
      if (x <= 0) return c;
    }
    return "US";
  };

  const count = weekday ? ri(32, 70) : ri(3, 6);
  for (let i = 0; i < count * 2 && out.economic.length < count; i++) {
    const country = pickCountry();
    const useUS = country === "US" && r() < 0.75;
    const template = useUS ? pick(US_EVENTS) : pick(GENERAL);
    const id = country + template[0];
    if (used.has(id)) continue;
    used.add(id);
    const [name, unit, base0, importance, spread] = template;
    const seed = rng(country + name);
    const base = useUS ? base0 : base0 * (0.55 + seed() * 0.9) + (seed() - 0.5) * spread;
    const hour = pick([0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 18, 20, 22, 23]);
    const minute = pick([0, 0, 0, 30, 45]);
    const ts = Date.parse(`${key}T${pad(hour)}:${pad(minute)}:00Z`);
    const prior = base + nz(spread);
    const forecast = r() < 0.55 ? prior + nz(spread * 0.5) : null;
    const actual = ts <= now ? (forecast != null ? forecast : prior) + nz(spread * 0.6) : null;
    const event: EconomicEvent = {
      type: "economic",
      ts,
      country,
      name,
      unit,
      importance,
      prior,
      forecast,
      actual,
      category: categoryOf(name),
    };
    out.economic.push(event);
  }

  const shuffle = <T,>(list: readonly T[]): T[] => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  if (weekday) {
    for (const [symbol, name] of shuffle(TICKERS).slice(0, ri(20, 48))) {
      const when = pick(["Before open", "After close", "Before open", "After close", "Time not supplied"]);
      const hour = when === "Before open" ? ri(10, 13) : when === "After close" ? ri(20, 22) : ri(13, 19);
      const ts = when === "Time not supplied" ? null : Date.parse(`${key}T${pad(hour)}:${pad(pick([0, 15, 30, 45]))}:00Z`);
      const past = (ts ?? parse(key).getTime() + 14 * 36e5) < now;
      const mr = rng("mc:" + symbol);
      const marketCap = Math.round(2e9 + 7e11 * Math.pow(mr(), 3));
      const eps = +(r() * 3 + 0.1).toFixed(2);
      const revenue = Math.round(marketCap * (0.03 + mr() * 0.55));
      const event: EarningsEvent = {
        type: "earnings",
        day: key,
        symbol,
        name,
        when,
        ts,
        country: "US",
        call: ts && r() < 0.5 ? ts + ri(2, 72) * 36e5 : null,
        epsEstimate: eps,
        epsActual: past ? +(eps + nz(0.3)).toFixed(2) : null,
        revenueEstimate: revenue,
        revenueActual: past ? Math.round(revenue * (1 + nz(0.05))) : null,
        marketCap,
        primary: r() > 0.12,
      };
      out.earnings.push(event);
    }
  }

  for (const [symbol, name] of shuffle(TICKERS).slice(0, weekday ? ri(15, 36) : dow === 0 ? ri(2, 5) : 0)) {
    const event: DividendEvent = {
      type: "dividends",
      day: key,
      symbol,
      name,
      amount: +(r() * 2.4 + 0.1).toFixed(3),
      yield: +(r() * 5.5 + 0.5).toFixed(2),
      frequency: pick(["Quarterly", "Quarterly", "Quarterly", "Monthly", "Semi-annual"]),
      paymentDay: addDays(key, ri(14, 35)),
      primary: r() > 0.12,
    };
    out.dividends.push(event);
  }

  const first = ["Nova", "Helix", "Orbit", "Lumen", "Vertex", "Aurora", "Quanta", "Zenith", "Pioneer", "Atlas"];
  const second = ["Bio", "Labs", "Energy", "Systems", "Robotics", "Capital", "Health", "Cloud"];
  const ipoCount = weekday ? ri(0, 3) : 0;
  for (let i = 0; i < ipoCount; i++) {
    const a = pick(first);
    const b = pick(second);
    const price = +(r() * 25 + 0.1).toFixed(2);
    const shares = ri(500000, 40000000);
    const event: IpoEvent = {
      type: "ipo",
      day: key,
      symbol: (a.slice(0, 2) + b.slice(0, 2)).toUpperCase(),
      name: `${a} ${b} Inc`,
      exchange: pick(["NASDAQ", "NYSE"]),
      price,
      shares,
      deal: +(price * shares).toFixed(0),
      status: pick(["Pending", "Expected"]),
      marketCap: null,
    };
    out.ipo.push(event);
  }

  return out;
}

/** The demo source: generated events for the days around a week. */
export const MOCK_CALENDAR_SOURCE: CalendarSource = {
  id: "demo",
  fetch(from: string, to: string): CalendarBundle {
    const out = emptyBundle();
    for (let day = from; day <= to; day = addDays(day, 1)) {
      const events = mockDay(day);
      out.economic.push(...events.economic);
      out.earnings.push(...events.earnings);
      out.dividends.push(...events.dividends);
      out.ipo.push(...events.ipo);
    }
    return out;
  },
};

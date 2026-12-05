/*
 * The Macro Maps indicator catalogue: five built-in indicators (the tabs)
 * and the economic indicators of every category, generated from the compact
 * "Name|kind|lo|hi" list of indicator-catalog.json.
 */
import { interpolateRgb, quantize } from "d3";
import catalog from "./indicator-catalog.json";
import { count, index, pct, signedUsd, usd } from "./format";

export type IndicatorFormat = (v: number) => string;
export type MacroIndicator = {
  id: string;
  name: string;
  /** The dialog's category; set for the built-ins too. */
  cat: string;
  /** Color scale stops of a legend, or derived from the data when absent. */
  bins?: number[];
  rng: [string, string];
  lo: number;
  hi: number;
  log?: boolean;
  /** The mock generator grows this series like GDP (compounding instead of seasonal levels). */
  gdp?: boolean;
  format: IndicatorFormat;
  colors: string[];
};

type Builtin = { id: string; name: string; bins: number[]; rng: [string, string]; lo: number; hi: number; log?: boolean };
type CategoryData = [name: string, rng: [string, string], items: string];
type Kind = "p" | "i" | "u" | "d" | "n";

const DATA = catalog as unknown as { builtins: Builtin[]; categories: CategoryData[] };

const KIND: Record<Kind, { f: IndicatorFormat; log?: boolean; gdp?: boolean }> = {
  p: { f: pct },
  i: { f: index },
  u: { f: usd, log: true, gdp: true },
  d: { f: signedUsd },
  n: { f: count, log: true, gdp: true },
};
const KD: Record<Kind, [lo: number, hi: number]> = { p: [-5, 25], i: [0, 150], u: [1e8, 1e12], d: [-5e10, 5e10], n: [1e3, 1e7] };

/** The default kind of a name without an explicit one (the ordering matters). */
function kindOf(name: string): Kind {
  if (/Index|CPI|PPI|PMI|Confidence|Sentiment|Outlook|Survey|Expectations|Rank|Score|Utilization|Assessment|Watchers|Conditions|Climate|Productivity|Gauge|Indicator/i.test(name)) return "i";
  if (/YoY|MoM|QoQ|Change|Growth|Inflation|Rate|Ratio/i.test(name)) return "p";
  if (/Debt|Spending|Income|Earnings|Wages?|Revenue|Wealth|Assets|Balance|Remittances|Profits|Costs?|Credit|Loans?|Prices?|Sales|Reserves|Investment|Exports?|Imports?|GDP|Expenditure|Borrowing|Receipts|Turnover|Funds|Payment|Rent|Capital|Surplus|Purchases|Bonds|Securities|Supply/i.test(name)) return "u";
  return "n";
}

const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const colorsOf = (rng: [string, string]): string[] => quantize(interpolateRgb(rng[0], rng[1]), 6) as unknown as string[];

/** Every indicator of the dialog, built-ins first. */
export const IND: MacroIndicator[] = DATA.builtins.map((b) => ({
  ...b,
  cat: "",
  format: b.id === "gdp" ? usd : pct,
  colors: colorsOf(b.rng),
}));

export type IndicatorCategory = { name: string; rng: [string, string]; items: MacroIndicator[] };

export const CAT: IndicatorCategory[] = DATA.categories.map(([name, rng, spec]) => {
  const items = spec.split(";").map((row) => {
    const [itemName, kind, lo, hi] = row.split("|");
    const k = (kind || kindOf(itemName)) as Kind;
    const K = KIND[k] ?? KIND.n;
    const D = KD[k] ?? KD.n;
    const low = lo !== undefined && Number.isFinite(+lo) ? +lo : D[0];
    const high = hi !== undefined && Number.isFinite(+hi) ? +hi : D[1];
    let found = IND.find((i) => i.name === itemName);
    if (!found) {
      found = {
        id: slug(itemName),
        name: itemName,
        cat: name,
        rng,
        lo: low,
        hi: high,
        ...(K.log ? { log: true } : {}),
        ...(K.gdp ? { gdp: true } : {}),
        format: K.f,
        colors: colorsOf(rng),
      };
      IND.push(found);
    }
    found.cat = name;
    return found;
  });
  return { name, rng, items };
});

export const INDICATOR_BY_ID = new Map(IND.map((i) => [i.id, i] as const));

export const DEFAULT_FAVORITES: readonly string[] = ["inflation", "interest", "gdp", "unemployment", "debt"];

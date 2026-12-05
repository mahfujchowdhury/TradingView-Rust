/*
 * MOCK DATA of Macro Maps — the one file to replace with a real source.
 *
 * `mockSeries(indicator)` has the same shape as a real source: a raw series
 * per country (ISO3 or ISO numeric key), sparse monthly points, newest last.
 * The app's data loader (data.ts) normalizes it to the monthly grid. To use
 * real data, fetch it in data.ts (CONFIG.source = "http") or call
 * `setData(indicatorId, { "USA": [["2026-10", 3.1], ...] })`; nothing else
 * in the panel reads this file.
 */
import { N, START, ymOf } from "./format";
import type { MacroIndicator } from "./indicators";
import type { RawSeries } from "./types";
import { A2N } from "./world";

type MockProfile = {
  /** The newest value, when the demo has one. */
  cur?: Record<string, number>;
  /** A year's level relative to the newest value. */
  sh?: (year: number) => number;
  /** Noise per step. */
  sd?: number;
  /** Values may go below zero. */
  neg?: boolean;
  /** Compounding GDP-like growth. */
  gdp?: boolean;
};

const MAJ = "USA GBR FRA DEU ITA JPN CAN AUS SWE CHE NLD ESP NOR DNK".split(" ");

/** "USA 3 CAN 2.4 ..." → { USA: 3, CAN: 2.4, ... }. */
const O = (s: string): Record<string, number> => {
  const t = s.split(" ");
  const out: Record<string, number> = {};
  for (let i = 0; i < t.length; i += 2) out[t[i]] = +t[i + 1];
  return out;
};

const EZ = "DEU FRA ITA ESP NLD BEL AUT IRL PRT FIN GRC SVK SVN EST LVA LTU LUX HRV CYP".split(" ");
const interestCur = (): Record<string, number> => {
  const out = O(
    "USA 3.75 GBR 3.75 JPN .75 CHN 3 CHE 0 AUS 3.6 CAN 2.25 BRA 15 MEX 7 TUR 38 ARG 29 RUS 16 IND 5.5 ZAF 6.75 KOR 2.5 IDN 4.75 NGA 27 EGY 21 PAK 11 SAU 4.5 NOR 4 SWE 1.75 POL 4 HUN 6.5 CHL 4.5 COL 9.25 PER 4.25 NZL 2.25 IRN 23 VEN 40",
  );
  for (const a of EZ) out[a] = 2.15;
  return out;
};

/** The mock profiles of the five built-in indicators. */
const PROFILES: Record<string, MockProfile> = {
  inflation: {
    cur: O(
      "USA 3 CAN 2.4 GBR 3.4 DEU 2.2 FRA 1.4 ITA 1.6 JPN 2.6 CHN .2 IND 4.1 BRA 4.6 RUS 7.8 TUR 33 ARG 31 VEN 70 IRN 38 SDN 60 SSD 45 NGA 22 EGY 13 PAK 5 ZWE 14 LBN 15 SYR 40 MMR 28 ETH 14 GHA 12 AUS 3.2 MEX 3.7 ZAF 3.5 CHE .3 KOR 2",
    ),
    sh: (y) => (y < 1921 ? 2.5 : y >= 1973 && y < 1983 ? 2 : y >= 2021 && y < 2024 ? 1.6 : y >= 1983 && y < 2020 ? 0.8 : 1),
    sd: 0.15,
    neg: true,
  },
  interest: {
    cur: interestCur(),
    sh: (y) => (y >= 1979 && y < 1985 ? 2.6 : y >= 2009 && y < 2022 ? 0.25 : y >= 1990 && y < 2009 ? 1.3 : 1),
    sd: 0.04,
  },
  gdp: {
    cur: O(
      "USA 30.3e12 CHN 19.5e12 DEU 4.9e12 JPN 4.2e12 IND 4.2e12 GBR 3.7e12 FRA 3.2e12 ITA 2.4e12 CAN 2.3e12 BRA 2.3e12 RUS 2.2e12 MEX 1.9e12 KOR 1.9e12 AUS 1.8e12 ESP 1.8e12 IDN 1.4e12 NLD 1.3e12 TUR 1.3e12 SAU 1.1e12 CHE .95e12",
    ),
    gdp: true,
  },
  unemployment: {
    cur: O(
      "USA 4.4 ESP 10.5 GRC 8.5 ZAF 32 FRA 7.6 ITA 6.1 DEU 3.7 JPN 2.5 CHN 5.1 IND 4.8 BRA 5.6 GBR 4.9 CAN 6.8 AUS 4.3 TUR 8.5 ARG 7.5 KOR 2.8 SAU 3.5 MEX 2.7 NGA 4.3 EGY 6.5 IRN 8 CHE 4.6 POL 2.9 CZE 2.8",
    ),
    sh: (y) => (y >= 1930 && y < 1940 ? 2 : y >= 2009 && y < 2013 ? 1.3 : y === 2020 ? 1.4 : 1),
    sd: 0.04,
  },
  debt: {
    cur: O(
      "JPN 235 GRC 150 ITA 138 USA 124 FRA 116 GBR 101 CAN 105 BRA 88 IND 82 CHN 96 DEU 63 ESP 101 SDN 200 LBN 170 ARG 85 ZAF 76 EGY 88 TUR 25 RUS 20 SAU 27 AUS 48 KOR 55 MEX 53 NOR 40 CHE 36 EST 24",
    ),
    sh: (y) => Math.max(0.25, 1 - (2026 - y) * 0.012),
    sd: 0.02,
  },
};

const hash = (s: string): number => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};

const rng = (a: number): (() => number) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/**
 * The demo series of `ind`: one point per month from the newest backwards,
 * every country of the map, with the five built-ins carrying their reference
 * profile and the other indicators a generic one.
 */
export function mockSeries(ind: MacroIndicator): RawSeries {
  const profile = PROFILES[ind.id] ?? {};
  const sh = profile.sh ?? (() => 1);
  const sd = profile.sd ?? 0.06;
  const neg = profile.neg ?? ind.lo < 0;
  const gdp = profile.gdp ?? !!ind.gdp;
  const out: RawSeries = {};
  for (const a of Object.keys(A2N)) {
    if (a === "ATA") continue;
    const r = rng(hash(a + ind.id));
    let cur = profile.cur?.[a];
    if (cur == null) cur = ind.log ? ind.lo * Math.pow(ind.hi / ind.lo, r()) : ind.lo + (ind.hi - ind.lo) * r();
    const from = MAJ.includes(a) ? 0 : ((45 + r() * 50) * 12) | 0;
    const points: RawSeries[string] = [];
    let v = cur;
    for (let t = N - 1; t >= from; t--) {
      points.push([ymOf(t), v]);
      const year = Math.floor((START + t) / 12);
      if (gdp) {
        v *= Math.exp(-(0.04 + 0.03 * (r() - 0.5)) / 12);
      } else {
        v += (cur * sh(year) - v) * 0.12 + (r() - 0.5) * sd * Math.max(Math.abs(cur), 1);
        if (!neg) v = Math.max(v, 0);
      }
    }
    out[a] = points;
  }
  return out;
}

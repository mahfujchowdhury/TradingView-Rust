/** The tenors a curve is measured at, shortest first. */
export type Tenor = "1M" | "2M" | "3M" | "4M" | "6M" | "1Y" | "2Y" | "3Y" | "5Y" | "7Y" | "10Y" | "20Y" | "30Y";

/** One curve in the comparison: a country on a date. */
export type CurveRow = {
  /** Stable id (React/DOM rows, removal). */
  id: string;
  /** ISO 3166-1 alpha-2 code of the country, for its flag. */
  code: string;
  /** Country name as the source gives it (data, not translated). */
  country: string;
  /** "Current", "1 month ago", "1 year ago" or "" when a picked date has no relative label. */
  name: string;
  /** ISO yyyy-mm-dd of the curve. */
  date: string;
  /** Shown on the chart. */
  on: boolean;
  /** The rate in percent at each of TENORS, in the same order. */
  values: number[];
};

/** A country the chart can add, with the short and long rate that shape its demo curve. */
export type CurveCountry = {
  code: string;
  name: string;
  region: string;
  /** Short-rate percent: the curve's left end. */
  shortRate: number;
  /** Long-rate percent: the curve's right end. */
  longRate: number;
};

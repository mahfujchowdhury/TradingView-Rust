/** The calendar's four tabs. */
export type CalendarTab = "economic" | "earnings" | "dividends" | "ipo";

export type Importance = 1 | 2 | 3;

export type EconomicEvent = {
  type: "economic";
  /** UNIX ms of the release (the day's UTC time). */
  ts: number;
  /** ISO country code. */
  country: string;
  name: string;
  /** A unit the value formatter knows: "%", "K", "M", "B$", "BARS", "raw", "raw0". */
  unit: string;
  importance: Importance;
  prior: number | null;
  forecast: number | null;
  actual: number | null;
  category: string;
};

export type EarningsEvent = {
  type: "earnings";
  /** ISO day (yyyy-mm-dd). */
  day: string;
  symbol: string;
  name: string;
  /** "Before open", "After close", "During market" or "Time not supplied". */
  when: string;
  /** UNIX ms of the report, null when the time is not supplied. */
  ts: number | null;
  country: string;
  /** UNIX ms of the earnings call, null when there is none. */
  call: number | null;
  epsEstimate: number | null;
  epsActual: number | null;
  revenueEstimate: number | null;
  revenueActual: number | null;
  marketCap: number | null;
  /** Listed on the primary exchange (the primary-listing filter). */
  primary: boolean;
};

export type DividendEvent = {
  type: "dividends";
  day: string;
  symbol: string;
  name: string;
  amount: number;
  /** Percent. */
  yield: number;
  frequency: string;
  /** ISO day of the payment. */
  paymentDay: string;
  primary: boolean;
};

export type IpoEvent = {
  type: "ipo";
  day: string;
  symbol: string;
  name: string;
  exchange: string;
  price: number;
  shares: number | null;
  /** Offer price × shares. */
  deal: number | null;
  status: string;
  marketCap: number | null;
};

export type CalendarEvent = EconomicEvent | EarningsEvent | DividendEvent | IpoEvent;

export type CalendarBundle = {
  economic: EconomicEvent[];
  earnings: EarningsEvent[];
  dividends: DividendEvent[];
  ipo: IpoEvent[];
};

export type CalendarCountry = {
  /** ISO 3166-1 alpha-2. */
  code: string;
  name: string;
  region: string;
};

/** Where the calendar's data comes from: the demo source now, a live one when real data is added. */
export type CalendarSource = {
  readonly id: string;
  /** Events of the days from `from` to `to` (ISO yyyy-mm-dd, inclusive). */
  readonly fetch: (from: string, to: string) => CalendarBundle | Promise<CalendarBundle>;
};

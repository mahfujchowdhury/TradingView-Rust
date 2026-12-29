/*
 * The chart metadata a Pine run needs, in the flat shape `pineRun*` /
 * `pineDatasetPut` take. The engine defaults every field, so sending none
 * keeps the old behavior (a daily chart with a default symbol); sending the
 * chart's makes `timeframe.*`, `syminfo.*`, `time(tf, session)` and the price
 * grid answer for what the user actually sees.
 */
import type { ChartContext } from "oakscriptjs/script";

export type PineContext = {
  timeframe?: string;
  timezone?: string;
  ticker?: string;
  tickerid?: string;
  mainTickerid?: string;
  prefix?: string;
  currency?: string;
  basecurrency?: string;
  symbolType?: string;
  description?: string;
  session?: string;
  sessionHours?: string;
  mintick?: number;
  minmove?: number;
  pricescale?: number;
  pointvalue?: number;
  mincontract?: number;
  root?: string;
  country?: string;
  currentContract?: string;
  volumetype?: string;
  expirationDate?: number;
  /** Host series for external `request.security` selectors (lower-timeframe
   *  requests the host rewrote): selector -> value per chart bar, null = na. */
  requestData?: Record<string, (number | null)[]>;
};

/** The session hours of a `ChartContext.session` (a spec object or a string). */
function sessionHoursOf(session: ChartContext["session"]): string | undefined {
  if (typeof session === "string") return session;
  if (session && typeof session === "object" && typeof session.session === "string") return session.session;
  return undefined;
}

/** A symbol split into the exchange prefix and the ticker (both may be absent). */
function splitTicker(tickerid: string | undefined): { prefix?: string; ticker?: string } {
  if (!tickerid) return {};
  const colon = tickerid.indexOf(":");
  if (colon < 0) return { ticker: tickerid };
  return { prefix: tickerid.slice(0, colon), ticker: tickerid.slice(colon + 1) };
}

/**
 * The `PineContext` of a chart. `undefined` when there is no chart (the
 * agent's checks, tests): the engine then keeps its defaults. Fields the host
 * does not know are left out; serde fills the same defaults the VM uses for
 * `na`/missing values.
 */
export function pineContextOf(chart: ChartContext | undefined): PineContext | undefined {
  if (!chart) return undefined;
  const split = splitTicker(chart.tickerid);
  const source: Record<string, unknown> = {
    timeframe: chart.timeframe,
    timezone: chart.timezone,
    ticker: chart.ticker ?? split.ticker,
    tickerid: chart.tickerid,
    mainTickerid: chart.mainTickerid ?? chart.tickerid,
    prefix: chart.prefix ?? split.prefix,
    currency: chart.currency,
    basecurrency: chart.basecurrency,
    symbolType: chart.symbolType,
    description: chart.description,
    session: chart.sessionType,
    sessionHours: sessionHoursOf(chart.session),
    mintick: chart.mintick,
    minmove: chart.minmove,
    pricescale: chart.pricescale,
    pointvalue: chart.pointvalue,
    mincontract: chart.mincontract,
    root: chart.root,
    country: chart.country,
    currentContract: chart.currentContract,
    volumetype: chart.volumetype,
    expirationDate: chart.expirationDate,
  };
  const requestData = (chart as ChartContext & { requestData?: PineContext['requestData'] }).requestData;
  if (requestData) source.requestData = requestData;
  const context: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && value !== null) context[key] = value;
  }
  return context as PineContext;
}

/** A stable, compact identity of a context for cache keys. */
export function pineContextKey(context: PineContext | undefined): string {
  if (!context) return "";
  let hash = 0x811c9dc5;
  const text = JSON.stringify(context);
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

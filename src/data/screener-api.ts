/*
 * Stock screener backend calls (Rust `screener_*` commands). The backend
 * polls the market every 10 s while at least one owner has the screener open
 * and emits `screener-update` after every poll; scans run on its in-memory
 * table.
 *
 * With the local TradingView bridge (see tv-bridge.ts) the table is scanned on
 * demand instead: the scan's grammar is the scanner's, the status is complete
 * at once, and the poll event is a timer that keeps auto-refresh working.
 */
import { commands, events, type FieldInfo, type ScanRequest, type ScanResult, type ScreenerProgress, type ScreenerStatus, type ScreenerUpdate } from "../bindings";
import { catalogFieldIds, isCustomField } from "./screener-catalog";
import { TV_BRIDGE, bridgeGet, bridgePost } from "./tv-bridge";

/** Fields the scanner answers as text (the rest of its fundamentals are numbers). */
const TEXT_FIELDS = new Set([
  "f.asset_class", "f.brand", "f.country", "f.dividend_treatment", "f.dividends_frequency",
  "f.fiscal_period", "f.issuer", "f.leverage", "f.leverage_ratio", "f.leveraged", "f.management",
  "f.index_tracked",
]);

/** Field ids the scanner cannot filter (index membership, primary listing, candle patterns): a screen using them
 *  gets an empty table, so they stay "unavailable" and planScreen drops them. */
const UNFILTERABLE = new Set(["listing", "indexes", "candlestick_patterns"]);

async function unwrap<T>(p: Promise<{ status: "ok"; data: T } | { status: "error"; error: string }>): Promise<T> {
  const r = await p;
  if (r.status === "error") throw new Error(r.error);
  return r.data;
}

/** Start polling for `owner` (window label + ":screener"). */
export const screenerOpen = (owner: string): Promise<ScreenerStatus> => {
  if (TV_BRIDGE) return Promise.resolve({ version: 0, updatedMs: Date.now(), total: 0, stateAsof: null, complete: true });
  return unwrap(commands.screenerOpen(owner));
};
/** Stop polling for `owner`. */
export const screenerClose = (owner: string): Promise<null> => (TV_BRIDGE ? Promise.resolve(null) : unwrap(commands.screenerClose(owner)));
/** Scan the market table. The custom lengths it reads ("EMA137") are asked for first: the backend computes them
 *  from the closes file and they hold values from its next update (null before). */
export const screenerScan = async (req: ScanRequest): Promise<ScanResult> => {
  if (TV_BRIDGE) return bridgePost<ScanResult>("/scan", req);
  const custom = customFieldsOf(req).filter((f) => !askedCustom.has(f));
  if (custom.length) {
    for (const f of custom) askedCustom.add(f);
    await unwrap(commands.screenerCustomFields(custom)).catch((e) => console.warn("[screener] custom lengths", e));
  }
  return unwrap(commands.screenerScan(req));
};

const askedCustom = new Set<string>();

/** Custom-length field ids a scan reads: columns, filter sides, sort. */
export function customFieldsOf(req: ScanRequest): string[] {
  const ids = new Set<string>();
  const visit = (v: unknown) => {
    if (typeof v === "string" && isCustomField(v)) ids.add(v);
    else if (Array.isArray(v)) v.forEach(visit);
  };
  for (const c of req.columns) visit(c);
  for (const cl of req.filter) {
    visit(cl.left);
    visit(cl.right);
  }
  if (req.sort) visit(req.sort.sortBy);
  return [...ids];
}
/** Download progress of what the next complete table waits on (the loading wheel). */
export const screenerProgress = (): Promise<ScreenerProgress> =>
  TV_BRIDGE ? Promise.resolve({ receivedBytes: null, totalBytes: null, downloading: [] }) : unwrap(commands.screenerProgress());
/** Every field the backend lists; with the bridge the reference and daily-state fields are live too (the scanner
 *  answers them), except the ids it cannot filter. */
export const screenerFields = async (): Promise<FieldInfo[]> => {
  const list = await unwrap(commands.screenerFields());
  if (!TV_BRIDGE) return list;
  // The Rust catalog leaves the fundamentals out until a gateway state file is loaded; the scanner serves them, so
  // add the fields the columns ask for when it does not list them.
  const known = new Set(list.map((f) => f.id));
  const extra: FieldInfo[] = catalogFieldIds()
    .filter((id) => !known.has(id))
    .map((id) => ({ id, kind: TEXT_FIELDS.has(id) ? "text" : "number", source: "state", available: true }));
  return [...list.map((f) => (f.available || UNFILTERABLE.has(f.id) ? f : { ...f, available: true })), ...extra];
};
/** Distinct values of a text field (sector, industry) in the loaded data. */
export const screenerValues = (field: string): Promise<string[]> =>
  TV_BRIDGE ? bridgeGet<string[]>(`/values?field=${encodeURIComponent(field)}`) : unwrap(commands.screenerValues(field));

/** Subscribe to the per-poll update event. Returns the unlisten function. */
export function onScreenerUpdate(cb: (u: ScreenerUpdate) => void): Promise<() => void> {
  if (TV_BRIDGE) {
    let version = 0;
    const timer = window.setInterval(
      () => cb({ version: ++version, updatedMs: Date.now(), total: 0, stateAsof: null, complete: true, error: null }),
      POLL_MS,
    );
    return Promise.resolve(() => window.clearInterval(timer));
  }
  return events.screenerUpdate.listen((e) => cb(e.payload));
}

/** Backend poll period (the refresh countdown restarts at every update). */
export const POLL_MS = 10_000;

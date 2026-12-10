/**
 * The calendar's days are UTC ISO keys ("2026-12-08"): the week runs Monday
 * to Sunday wherever the machine is. Times are UNIX ms and shown in the
 * calendar's chosen time zone.
 */

const pad = (n: number): string => String(n).padStart(2, "0");

/** ISO yyyy-mm-dd of a UTC date. */
export const keyOf = (d: Date): string => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** The UTC midnight of an ISO key. */
export function parseKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(key: string, n: number): string {
  const d = parseKey(key);
  d.setUTCDate(d.getUTCDate() + n);
  return keyOf(d);
}

/** The Monday of the week a day belongs to. */
export function mondayOf(key: string): string {
  return addDays(key, -((parseKey(key).getUTCDay() + 6) % 7));
}

/**
 * The six weeks of a month's calendar, Monday first: 42 ISO days from the
 * Monday of the week that holds the 1st, so the grid has the same shape every
 * month. Days outside the month belong to the neighbouring months.
 */
export function monthCells(year: number, month: number): string[] {
  const first = new Date(year, month - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(year, month - 1, 1 - lead);
  const out: string[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    out.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  }
  return out;
}

/** Today in the machine's time zone as a UTC day key. */
export function todayKey(): string {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

/** A time formatter in `tz` (`"local"`: the machine's zone). */
export function timeFormatter(tz: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-CA", { ...options, ...(tz && tz !== "local" ? { timeZone: tz } : {}) });
}

/** The day key of a UNIX time in `tz`. */
export function zonedDay(ts: number, tz: string): string {
  return timeFormatter(tz, { year: "numeric", month: "2-digit", day: "2-digit" }).format(ts);
}

/** hh:mm (24 h) of a UNIX time in `tz`. */
export function zonedTime(ts: number, tz: string): string {
  return timeFormatter(tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ts);
}

/** "(UTC+6)" style offset of `tz`, for the time-zone button. */
export function offsetLabel(tz: string): string {
  try {
    const p = new Intl.DateTimeFormat("en-US", {
      ...(tz && tz !== "local" ? { timeZone: tz } : {}),
      timeZoneName: "shortOffset",
    })
      .formatToParts(new Date())
      .find((x) => x.type === "timeZoneName");
    const v = p?.value ?? "GMT";
    return v === "GMT" ? "UTC" : v.replace("GMT", "UTC");
  } catch {
    return "UTC";
  }
}

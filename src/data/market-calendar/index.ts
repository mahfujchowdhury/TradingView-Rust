/**
 * Market calendar data: the source (./mock today), country and category
 * lists, and the time zones of its clock. The panel reads only this module.
 */
import { TIMEZONES } from "../timezones";
import { TV_BRIDGE } from "../tv-bridge";
import { LIVE_CALENDAR_SOURCE } from "./live";
import { MOCK_CALENDAR_SOURCE } from "./mock";
import type { CalendarSource } from "./types";

export * from "./dates";
export * from "./format";
export * from "./live";
export * from "./mock";
export type * from "./types";

/** The data source the calendar opens with: live economic releases, earnings, dividends and IPOs when the
 *  TradingView bridge runs, the demo otherwise. */
export const calendarSource: CalendarSource = TV_BRIDGE ? LIVE_CALENDAR_SOURCE : MOCK_CALENDAR_SOURCE;

/** The clock's zones, "Local time" first (the machine's). */
export const CALENDAR_TIMEZONES: { id: string; label: string }[] = [
  { id: "local", label: "Local time" },
  { id: "UTC", label: "UTC" },
  ...["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Sao_Paulo", "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Athens", "Europe/Istanbul", "Europe/Moscow", "Asia/Dubai", "Asia/Karachi", "Asia/Kolkata", "Asia/Dhaka", "Asia/Bangkok", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Shanghai", "Asia/Tokyo", "Asia/Seoul", "Australia/Sydney", "Pacific/Auckland"].map((id) => ({
    id,
    label: TIMEZONES.find((t) => t.iana === id)?.label.replace(/^\([^)]*\)\s*/, "") ?? id,
  })),
];

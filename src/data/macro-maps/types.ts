/** A sparse point of a raw series: its month ("2026-11") and value. */
export type SeriesPoint = [month: string, value: number | null];
/** Raw series per country: ISO3 or ISO numeric keys. */
export type RawSeries = Record<string, SeriesPoint[]>;
/** A country's values on the monthly grid; null where it has none. */
export type NormalizedSeries = Record<string, (number | null)[]>;

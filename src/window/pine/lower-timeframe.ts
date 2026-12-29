/*
 * Lower-timeframe `request.security(syminfo.tickerid, tf, ...)` support for the
 * Pine host. PineWASM resamples the chart feed upwards only: a request for a
 * timeframe below the chart's aborts the run. The VM does read a host series
 * for an external symbol selector, so the host rewrites those calls to a
 * literal chart symbol, fetches the lower-timeframe bars the chart already
 * knows how to load, and supplies each chart bar's last closed lower-timeframe
 * value through the run context's `requestData`.
 */
import type { Bar } from 'oakscriptjs';
import { intervalSeconds } from '../../data/interval';

export type LowerTfField = 'open' | 'high' | 'low' | 'close' | 'volume' | 'hl2' | 'hlc3' | 'ohlc4' | 'hlcc4';

const FIELDS = new Set<string>(['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'hlcc4']);

export type LowerTfRequest = { symbol: string; timeframe: string; fields: LowerTfField[] };
export type LowerTfPlan = { source: string; requests: LowerTfRequest[] };

type Arg = { text: string; start: number; end: number };
type Call = { start: number; open: number; close: number };

function splitArgs(inner: string, base: number): Arg[] {
  const args: Arg[] = [];
  let start = 0;
  let depth = 0;
  let quote = '';
  for (let i = 0; i <= inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if ((ch === ',' && depth === 0) || i === inner.length) {
      const raw = inner.slice(start, i);
      const lead = raw.length - raw.trimStart().length;
      const text = raw.trim();
      args.push({ text, start: base + start + lead, end: base + start + lead + text.length });
      start = i + 1;
    }
  }
  return args;
}

/** `request.security(...)` calls outside comments and strings. */
function securityCalls(source: string): Call[] {
  const calls: Call[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') i += 2;
        else if (source[i] === quote) {
          i++;
          break;
        } else i++;
      }
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (source.startsWith('request.security', i)) {
      const before = i > 0 ? source[i - 1] : '';
      const after = source[i + 16] ?? '';
      if (!/[A-Za-z0-9_.]/.test(before) && !/[A-Za-z0-9_]/.test(after)) {
        let j = i + 16;
        while (j < source.length && /\s/.test(source[j])) j++;
        if (source[j] === '(') {
          let depth = 0;
          let k = j;
          let quote = '';
          for (; k < source.length; k++) {
            const c = source[k];
            if (quote) {
              if (c === '\\') k++;
              else if (c === quote) quote = '';
              continue;
            }
            if (c === '"' || c === "'") quote = c;
            else if (c === '/' && source[k + 1] === '/') {
              while (k < source.length && source[k] !== '\n') k++;
            } else if (c === '(') depth++;
            else if (c === ')') {
              depth--;
              if (depth === 0) break;
            }
          }
          if (depth === 0) {
            calls.push({ start: i, open: j, close: k });
            i = k + 1;
            continue;
          }
        }
      }
    }
    i++;
  }
  return calls;
}

function plainFields(expression: string): LowerTfField[] | null {
  const text = expression.trim();
  let names: string[];
  if (text.startsWith('[') && text.endsWith(']')) {
    names = text
      .slice(1, -1)
      .split(',')
      .map((name) => name.trim());
  } else {
    names = [text];
  }
  if (!names.length) return null;
  const fields: LowerTfField[] = [];
  for (const name of names) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null;
    const field = name.toLowerCase();
    if (!FIELDS.has(field)) return null;
    if (!fields.includes(field as LowerTfField)) fields.push(field as LowerTfField);
  }
  return fields;
}

/**
 * Rewrite same-symbol `request.security` calls whose timeframe is below the
 * chart's to a literal chart symbol, and list the host series they need.
 * Null when the source has no such call (the VM handles the script as before).
 */
export function lowerTimeframePlan(
  source: string,
  chart: { tickerid?: string; timeframe?: string } | undefined,
): LowerTfPlan | null {
  const symbol = chart?.tickerid?.trim();
  const chartSeconds = chart?.timeframe ? intervalSeconds(chart.timeframe) : null;
  if (!symbol || !chartSeconds) return null;

  const edits: { start: number; end: number; text: string }[] = [];
  const requests = new Map<string, LowerTfRequest>();
  for (const call of securityCalls(source)) {
    const args = splitArgs(source.slice(call.open + 1, call.close), call.open + 1);
    if (args.length < 3 || args[0].text !== 'syminfo.tickerid') continue;
    const tfMatch = /^"([^"\\]+)"$/.exec(args[1].text);
    if (!tfMatch) continue;
    const timeframe = tfMatch[1];
    const seconds = intervalSeconds(timeframe);
    if (!seconds || seconds >= chartSeconds) continue;
    // The host lane returns one series per bar: gaps/lookahead flags would be
    // ignored by it, so leave calls that ask for them to the VM's own error.
    if (args.slice(3).some((arg) => arg.text !== 'barmerge.gaps_off' && arg.text !== 'barmerge.lookahead_off')) continue;
    const fields = plainFields(args[2].text);
    if (!fields) continue;

    edits.push({ start: args[0].start, end: args[0].end, text: JSON.stringify(symbol) });
    const key = `${symbol}\u0000${timeframe}`;
    const existing = requests.get(key);
    if (existing) {
      for (const field of fields) if (!existing.fields.includes(field)) existing.fields.push(field);
    } else {
      requests.set(key, { symbol, timeframe, fields: [...fields] });
    }
  }
  if (!edits.length) return null;

  let rewritten = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end);
  }
  return { source: rewritten, requests: [...requests.values()] };
}

function fieldValue(bar: Bar, field: LowerTfField): number | null {
  const open = Number(bar.open);
  const high = Number(bar.high);
  const low = Number(bar.low);
  const close = Number(bar.close);
  let value: number;
  switch (field) {
    case 'open':
      value = open;
      break;
    case 'high':
      value = high;
      break;
    case 'low':
      value = low;
      break;
    case 'close':
      value = close;
      break;
    case 'volume':
      value = Number(bar.volume ?? NaN);
      break;
    case 'hl2':
      value = (high + low) / 2;
      break;
    case 'hlc3':
      value = (high + low + close) / 3;
      break;
    case 'ohlc4':
      value = (open + high + low + close) / 4;
      break;
    case 'hlcc4':
      value = (high + low + 2 * close) / 4;
      break;
  }
  return Number.isFinite(value) ? value : null;
}

/**
 * Per-chart-bar host series for a lower-timeframe plan: the last lower bar
 * that opened before the chart bar's close, evaluated as Pine's
 * `request.security` does with lookahead off. Null while any lower series is
 * still loading or could not be loaded.
 */
export function lowerTimeframeData(
  plan: LowerTfPlan,
  chartBars: readonly { time: number }[],
  chartTimeframe: string | undefined,
  barsOf: (request: LowerTfRequest) => readonly Bar[] | undefined,
): { data: Record<string, (number | null)[]>; key: string } | null {
  const chartSeconds = chartTimeframe ? intervalSeconds(chartTimeframe) : null;
  const data: Record<string, (number | null)[]> = {};
  const keyParts: string[] = [];
  for (const request of plan.requests) {
    const bars = barsOf(request);
    if (bars === undefined) return null;
    if (!bars.length) {
      // Loaded but failed/empty: serve `na` instead of holding the study in loading forever.
      keyParts.push(`${request.symbol}|${request.timeframe}|0`);
      for (const field of request.fields) {
        data[`security/${request.symbol}/${request.timeframe}/${field}`] = new Array(chartBars.length).fill(null);
      }
      continue;
    }
    const last = bars[bars.length - 1];
    keyParts.push(
      `${request.symbol}|${request.timeframe}|${bars.length}|${bars[0].time}|${last.time}|${last.open}|${last.high}|${last.low}|${last.close}`,
    );
    const pick: number[] = new Array(chartBars.length);
    let j = -1;
    for (let i = 0; i < chartBars.length; i++) {
      const end =
        i + 1 < chartBars.length ? chartBars[i + 1].time : chartSeconds ? chartBars[i].time + chartSeconds : Infinity;
      while (j + 1 < bars.length && Number(bars[j + 1].time) < end) j++;
      pick[i] = j;
    }
    for (const field of request.fields) {
      const values: (number | null)[] = new Array(chartBars.length);
      for (let i = 0; i < chartBars.length; i++) values[i] = pick[i] >= 0 ? fieldValue(bars[pick[i]], field) : null;
      data[`security/${request.symbol}/${request.timeframe}/${field}`] = values;
    }
  }
  return { data, key: keyParts.join(';') };
}

/*
 * Market Calendar: economic releases, earnings, dividends and IPOs of a week,
 * in the Screener's right split view (or its overlay and full screen). The
 * panel shell (resizer, split / overlay, collapse, full screen, close) is the
 * Screener's, as Macro Maps' and Yield Curves'.
 *
 * The demo data lives in src/data/market-calendar/mock.ts: that is the file to
 * replace with a live CalendarSource (the panel fetches through it).
 */
import { For, Show, createMemo, createResource, createSignal, onCleanup, onMount } from "solid-js";
import { Icon } from "../../components/Icon";
import * as kv from "../../data/kv";
import {
  G20_CODES,
  MOCK_CATEGORIES,
  MOCK_COUNTRIES,
  addDays,
  bigValue,
  calendarSource,
  dateLabel,
  dayLongLabel,
  mondayOf,
  monthDayLabel,
  offsetLabel,
  rangeTitle,
  surprise,
  surpriseText,
  todayKey,
  usdValue,
  valueText,
  zonedDay,
  zonedTime,
} from "../../data/market-calendar";
import type { CalendarBundle, CalendarEvent, CalendarTab, DividendEvent, EconomicEvent, IpoEvent } from "../../data/market-calendar";
import {
  MARKET_CALENDAR_MIN_WIDTH,
  MARKET_CALENDAR_OVERLAY_MIN_WIDTH,
  marketCalendarPanel,
} from "../../data/market-calendar-store";
import { numberText, weekdayText } from "../../i18n/format";
import { translate, translateWith } from "../../i18n/translator";
import { CountryFlag } from "../common/CountryFlag";
import { CalIcon } from "./CalIcon";
import { CalendarPopover, CountriesDialog, type CalendarPop } from "./CalendarOverlays";

type Sort = { tab: CalendarTab; col: number; dir: 1 | -1 };

const TABS: CalendarTab[] = ["economic", "earnings", "dividends", "ipo"];
const TAB_LABEL: Record<CalendarTab, string> = { economic: "Economic", earnings: "Earnings", dividends: "Dividends", ipo: "IPO" };

const TAB_DEFS: Record<CalendarTab, { tpl: string; lead: number; heads: string[] }> = {
  economic: { tpl: "78px 180px 50px minmax(0,2fr) repeat(3,minmax(0,1fr))", lead: 4, heads: ["Actual", "Forecast", "Prior"] },
  earnings: {
    tpl: "minmax(0,2.4fr) repeat(6,minmax(0,1fr)) minmax(0,1.15fr)",
    lead: 1,
    heads: ["Estimate EPS", "Actual EPS", "EPS surprise", "Estimate revenue", "Actual revenue", "Revenue surprise", "Market cap"],
  },
  dividends: { tpl: "minmax(0,3fr) repeat(4,minmax(0,1fr))", lead: 1, heads: ["Amount", "Ex-dividend date", "Payment date", "Dividend yield"] },
  ipo: {
    tpl: "minmax(0,2.6fr) repeat(6,minmax(0,1fr))",
    lead: 1,
    heads: ["Exchange", "Status", "Offer price", "Shares offered", "Deal amount", "Market cap"],
  },
};

const EMPTY: CalendarBundle = { economic: [], earnings: [], dividends: [], ipo: [] };
const ALL_CODES = new Set(MOCK_COUNTRIES.map((c) => c.code));

function readJson<T>(key: string): T | null {
  try {
    const raw = kv.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function markId(event: CalendarEvent): string {
  return `${event.type[0]}|${"symbol" in event ? event.symbol : ""}|${event.type === "economic" ? zonedDay(event.ts, "local") : event.day}`;
}

function dayOf(event: CalendarEvent, tz: string): string {
  return event.type === "economic" ? zonedDay(event.ts, tz) : event.day;
}

function sortValue(event: CalendarEvent, col: number): string | number | null {
  switch (event.type) {
    case "economic":
      return [event.actual, event.forecast, event.prior][col] ?? null;
    case "earnings":
      return [
        event.epsEstimate,
        event.epsActual,
        surprise(event.epsActual, event.epsEstimate),
        event.revenueEstimate,
        event.revenueActual,
        surprise(event.revenueActual, event.revenueEstimate),
        event.marketCap,
      ][col] ?? null;
    case "dividends":
      return [event.amount, event.day, event.paymentDay, event.yield][col] ?? null;
    case "ipo":
      return [event.exchange, event.status, event.price, event.shares, event.deal, event.marketCap][col] ?? null;
  }
}

function percent(value: number, digits: number): string {
  return `${numberText(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

function shareCount(value: number | null): string {
  return value == null ? "\u2014" : numberText(Math.round(value));
}

function BigCell(props: { value: number | null }) {
  return (
    <>
      {bigValue(props.value)}
      <span class="mc-cur" data-no-translate>{"usd"}</span>
    </>
  );
}

function SurpriseCell(props: { value: number | null }) {
  const cls = () => (props.value == null ? "" : props.value > 0 ? "mc-pos" : props.value < 0 ? "mc-neg" : "");
  return <span class={cls()}>{surpriseText(props.value)}</span>;
}

export function MarketCalendarPanel(props: { onSymbolSelect?: (symbol: string) => void }) {
  let contentEl: HTMLDivElement | undefined;

  const [weekStart, setWeekStart] = createSignal(mondayOf(todayKey()));
  const [selected, setSelected] = createSignal(todayKey());
  const [activeDay, setActiveDay] = createSignal(todayKey());
  const [tab, setTab] = createSignal<CalendarTab>((kv.getItem("ot:calendar:tab") as CalendarTab) || "economic");
  const [headerCollapsed, setHeaderCollapsed] = createSignal(kv.getItem("ot:calendar:header-collapsed") === "1");
  const [high, setHigh] = createSignal(kv.getItem("ot:calendar:high") === "1");
  const [cats, setCats] = createSignal<string[] | null>(readJson<string[]>("ot:calendar:categories"));
  const [countryMode, setCountryMode] = createSignal<"g20" | "world" | "custom">((kv.getItem("ot:calendar:country-mode") as "g20" | "world" | "custom") || "g20");
  const [customCodes, setCustomCodes] = createSignal<string[]>(readJson<string[]>("ot:calendar:country-codes") ?? []);
  const [primary, setPrimary] = createSignal(kv.getItem("ot:calendar:primary") === "1");
  const [tz, setTz] = createSignal(kv.getItem("ot:calendar:timezone") || "local");
  const [sort, setSort] = createSignal<Sort | null>(null);
  const [marks, setMarks] = createSignal<Record<string, string>>(readJson<Record<string, string>>("ot:calendar:marks") ?? {});
  const [pop, setPop] = createSignal<CalendarPop | null>(null);
  const [countriesOpen, setCountriesOpen] = createSignal(false);
  const [draftCodes, setDraftCodes] = createSignal<Set<string>>(new Set());
  const [countryQuery, setCountryQuery] = createSignal("");
  const [now, setNow] = createSignal(Date.now());

  const [bundle] = createResource(
    () => [addDays(weekStart(), -1), addDays(weekStart(), 7)] as const,
    ([from, to]) => calendarSource.fetch(from, to),
  );
  const data = (): CalendarBundle => bundle() ?? EMPTY;
  const overlay = () => marketCalendarPanel.mode() === "overlay";
  const days = createMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart(), i)));
  const today = todayKey();

  const countrySet = (): Set<string> => {
    if (countryMode() === "world") return ALL_CODES;
    if (countryMode() === "g20") return new Set(G20_CODES);
    return new Set(customCodes());
  };

  function applyFilters(list: CalendarEvent[], t: CalendarTab): CalendarEvent[] {
    if (t === "economic") {
      const cs = countryMode() === "world" ? null : countrySet();
      return list.filter(
        (e) =>
          e.type === "economic" &&
          (!cs || cs.has(e.country)) &&
          (!high() || e.importance >= 3) &&
          (!cats() || cats()!.includes(e.category)),
      );
    }
    if (primary() && (t === "earnings" || t === "dividends")) {
      return list.filter((e) => (e.type === "earnings" || e.type === "dividends") && e.primary);
    }
    return list;
  }

  function sortedList(t: CalendarTab): CalendarEvent[] {
    const list = applyFilters(data()[t] as CalendarEvent[], t).slice();
    list.sort((a, b) => {
      if (t === "economic" && a.type === "economic" && b.type === "economic") {
        return a.ts - b.ts || a.country.localeCompare(b.country) || a.name.localeCompare(b.name);
      }
      const symA = "symbol" in a ? a.symbol : "";
      const symB = "symbol" in b ? b.symbol : "";
      if (t === "earnings" && a.type === "earnings" && b.type === "earnings") return (a.ts ?? 0) - (b.ts ?? 0) || symA.localeCompare(symB);
      return symA.localeCompare(symB);
    });
    const s = sort();
    if (!s || s.tab !== t) return list;
    list.sort((a, b) => {
      const x = sortValue(a, s.col);
      const y = sortValue(b, s.col);
      const nx = x == null || x === "" || (typeof x === "number" && !Number.isFinite(x));
      const ny = y == null || y === "" || (typeof y === "number" && !Number.isFinite(y));
      if (nx || ny) return nx && ny ? 0 : nx ? 1 : -1;
      const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true });
      return (r || 0) * s.dir;
    });
    return list;
  }

  const lists = createMemo<Record<CalendarTab, CalendarEvent[]>>(() => ({
    economic: sortedList("economic"),
    earnings: sortedList("earnings"),
    dividends: sortedList("dividends"),
    ipo: sortedList("ipo"),
  }));

  const byDay = createMemo(() => {
    const out = new Map<string, Record<CalendarTab, CalendarEvent[]>>();
    for (const day of days()) out.set(day, { economic: [], earnings: [], dividends: [], ipo: [] });
    for (const t of TABS) {
      for (const event of lists()[t]) {
        const groups = out.get(dayOf(event, tz()));
        if (groups) groups[t].push(event);
      }
    }
    return out;
  });

  const visibleCount = (day: string, t: CalendarTab): number => byDay().get(day)?.[t].length ?? 0;

  function setWeek(start: string, day?: string): void {
    setWeekStart(start);
    const chosen = day ?? (today >= start && today <= addDays(start, 6) ? today : start);
    setSelected(chosen);
    setActiveDay(chosen);
    queueMicrotask(() => scrollToDay(chosen));
  }

  function scrollToDay(day: string): void {
    const node = contentEl?.querySelector<HTMLElement>(`[data-cal-day="${day}"]`);
    if (node && contentEl) contentEl.scrollTop += node.getBoundingClientRect().top - contentEl.getBoundingClientRect().top;
    setActiveDay(day);
    setSelected(day);
  }

  /** The day whose separator is the last one above the table's top edge (as the reference calendar's header). */
  function currentDay(): string | null {
    if (!contentEl) return null;
    const top = contentEl.getBoundingClientRect().top + 1;
    let cur: string | null = null;
    for (const section of contentEl.querySelectorAll<HTMLElement>("[data-cal-day]")) {
      if (section.getBoundingClientRect().top <= top) cur = section.dataset.calDay ?? cur;
      else break;
    }
    if (!cur) cur = contentEl.querySelector<HTMLElement>("[data-cal-day]")?.dataset.calDay ?? null;
    return cur;
  }

  function pickTab(next: CalendarTab): void {
    setTab(next);
    kv.setItem("ot:calendar:tab", next);
    queueMicrotask(() => scrollToDay(selected()));
  }

  function toggleHeader(): void {
    const next = !headerCollapsed();
    setHeaderCollapsed(next);
    kv.setItem("ot:calendar:header-collapsed", next ? "1" : "0");
  }

  function toggleHigh(): void {
    const next = !high();
    setHigh(next);
    kv.setItem("ot:calendar:high", next ? "1" : "0");
    queueMicrotask(() => scrollToDay(selected()));
  }

  function togglePrimary(): void {
    const next = !primary();
    setPrimary(next);
    kv.setItem("ot:calendar:primary", next ? "1" : "0");
    queueMicrotask(() => scrollToDay(selected()));
  }

  function setCatFilter(next: string[] | null): void {
    setCats(next);
    if (next) kv.setItem("ot:calendar:categories", JSON.stringify(next));
    else kv.removeItem("ot:calendar:categories");
    queueMicrotask(() => scrollToDay(selected()));
  }

  function openCountries(): void {
    setDraftCodes(countrySet());
    setCountryQuery("");
    setCountriesOpen(true);
  }

  function applyCountries(): void {
    const draft = draftCodes();
    if (draft.size === 0 || draft.size === ALL_CODES.size) {
      setCountryMode("world");
      setCustomCodes([]);
      kv.setItem("ot:calendar:country-mode", "world");
      kv.removeItem("ot:calendar:country-codes");
    } else if (draft.size === G20_CODES.length && G20_CODES.every((c) => draft.has(c))) {
      setCountryMode("g20");
      setCustomCodes([]);
      kv.setItem("ot:calendar:country-mode", "g20");
      kv.removeItem("ot:calendar:country-codes");
    } else {
      const list = [...draft];
      setCountryMode("custom");
      setCustomCodes(list);
      kv.setItem("ot:calendar:country-mode", "custom");
      kv.setItem("ot:calendar:country-codes", JSON.stringify(list));
    }
    setCountriesOpen(false);
    queueMicrotask(() => scrollToDay(selected()));
  }

  function setMark(id: string, color: string | null): void {
    const next = { ...marks() };
    if (color && next[id] !== color) next[id] = color;
    else delete next[id];
    setMarks(next);
    kv.setItem("ot:calendar:marks", JSON.stringify(next));
    setPop(null);
  }

  function sortColumn(col: number): void {
    const s = sort();
    setSort(s && s.tab === tab() && s.col === col ? { tab: tab(), col, dir: s.dir === 1 ? -1 : 1 } : { tab: tab(), col, dir: 1 });
  }

  function openMark(event: CalendarEvent, anchor: HTMLElement): void {
    const id = markId(event);
    if (pop()?.kind === "mark" && pop()?.markId === id) {
      setPop(null);
      return;
    }
    setPop({ kind: "mark", anchor, markId: id });
  }

  const onSymbol = (symbol: string): void => props.onSymbolSelect?.(symbol);

  onMount(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 10000);
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const day = currentDay();
        if (!day) return;
        setActiveDay(day);
        setSelected(day);
      });
    };
    contentEl?.addEventListener("scroll", onScroll, { passive: true });
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement as HTMLElement | null)?.tagName ?? "")) return;
      if (countriesOpen() || pop()) {
        if (e.key === "Escape") {
          e.preventDefault();
          setCountriesOpen(false);
          setPop(null);
        }
        return;
      }
      if (e.key === "ArrowLeft") setWeek(addDays(weekStart(), -7));
      else if (e.key === "ArrowRight") setWeek(addDays(weekStart(), 7));
      else if (e.key === "t" || e.key === "T") setWeek(mondayOf(todayKey()), todayKey());
      else if (e.key === "Escape" && !e.defaultPrevented) {
        if (marketCalendarPanel.fullscreen()) marketCalendarPanel.setFullscreen(false);
        else if (overlay()) marketCalendarPanel.setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => {
      window.clearInterval(clock);
      if (raf) cancelAnimationFrame(raf);
      contentEl?.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKey);
    });
  });

  const overallWidth = () =>
    marketCalendarPanel.overlayWidth() ?? Math.max(MARKET_CALENDAR_OVERLAY_MIN_WIDTH, Math.round(document.documentElement.clientWidth / 2));

  function beginResize(e: MouseEvent): void {
    e.preventDefault();
    const startX = e.clientX;
    const over = overlay();
    const startW = over ? overallWidth() : marketCalendarPanel.width();
    const set = (px: number, commit = false) =>
      over ? marketCalendarPanel.setOverlayWidth(px, commit) : marketCalendarPanel.setWidth(px, commit);
    const maxW = () =>
      Math.max(over ? MARKET_CALENDAR_OVERLAY_MIN_WIDTH : MARKET_CALENDAR_MIN_WIDTH, document.documentElement.clientWidth - (over ? 100 : 360));
    const onMove = (ev: MouseEvent) => set(Math.min(maxW(), startW + (startX - ev.clientX)));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      set(over ? overallWidth() : marketCalendarPanel.width(), true);
    };
    document.body.style.cursor = "ew-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  const clockText = () => `${zonedTime(now(), tz())} (${offsetLabel(tz())})`;
  const categoriesLabel = () => {
    const list = cats();
    if (!list || list.length === MOCK_CATEGORIES.length) return translate("All categories");
    return list.length === 1 ? list[0] : translateWith("{0} categories", list.length);
  };
  const def = () => TAB_DEFS[tab()];

  return (
    <div
      class="scr-split mc-split"
      classList={{ "is-fullscreen": marketCalendarPanel.fullscreen(), "is-overlay": overlay() }}
      style={
        overlay()
          ? { width: `${overallWidth()}px` }
          : marketCalendarPanel.fullscreen()
            ? undefined
            : { width: `${marketCalendarPanel.width()}px` }
      }
    >
      <Show when={!marketCalendarPanel.fullscreen()}>
        <div class="scr-resizer" role="separator" aria-orientation="vertical" onMouseDown={beginResize} />
      </Show>
      <section class="scr-panel" aria-label="Market Calendar">
        <header class="scr-panel-header">
          <div class="scr-panel-title-block">
            <Show when={!marketCalendarPanel.fullscreen()}>
              <button
                type="button"
                class="scr-light-btn scr-light-btn--ghost is-icon-only"
                title={overlay() ? "Move overlay to split-view" : "Move split-view to overlay"}
                aria-label={overlay() ? "Move overlay to split-view" : "Move split-view to overlay"}
                onClick={() => marketCalendarPanel.setMode(overlay() ? "split" : "overlay")}
              >
                <Icon name={overlay() ? "scr-overlay-to-split" : "scr-split-to-overlay"} size={28} />
              </button>
            </Show>
            <div class="scr-panel-title">{translate("Market Calendar")}</div>
          </div>
          <div class="scr-panel-buttons">
            <button type="button" class="scr-light-btn scr-light-btn--ghost is-icon-only" title={translate("Collapse panel")} aria-label={translate("Collapse panel")} onClick={() => marketCalendarPanel.collapse()}>
              <Icon name="st-footer-collapse-panel" size={28} />
            </button>
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              title={marketCalendarPanel.fullscreen() ? translate("Restore panel") : translate("Fullscreen mode")}
              aria-label={marketCalendarPanel.fullscreen() ? translate("Restore panel") : translate("Fullscreen mode")}
              onClick={() => {
                // Fullscreen is a split-view state: from the overlay, leave it first.
                if (overlay()) marketCalendarPanel.setMode("split");
                marketCalendarPanel.setFullscreen(!marketCalendarPanel.fullscreen());
              }}
            >
              <Icon name={marketCalendarPanel.fullscreen() ? "scr-panel-restore" : "scr-panel-fullscreen"} size={28} />
            </button>
            <button type="button" class="scr-light-btn scr-light-btn--ghost is-icon-only" title={translate("Close")} aria-label={translate("Close")} onClick={() => marketCalendarPanel.setOpen(false)}>
              <Icon name="scr-panel-close" size={28} />
            </button>
          </div>
        </header>

        <div class="scr-body mc-app">
          <div class="mc-bar1">
            <div class="mc-grp">
              <button type="button" class="mc-btn" onClick={() => setWeek(mondayOf(todayKey()), todayKey())}>
                {translate("Today")}
              </button>
              <button type="button" class="mc-btn mc-icon" title={translate("Select week")} aria-label={translate("Select week")} onClick={(e) => setPop({ kind: "week", anchor: e.currentTarget })}>
                <CalIcon name="cal" size={28} />
              </button>
              <button type="button" class="mc-btn mc-icon mc-ghost" title={translate("Previous week")} aria-label={translate("Previous week")} onClick={() => setWeek(addDays(weekStart(), -7))}>
                <CalIcon name="left" size={28} />
              </button>
              <button type="button" class="mc-btn mc-icon mc-ghost" title={translate("Next week")} aria-label={translate("Next week")} onClick={() => setWeek(addDays(weekStart(), 7))}>
                <CalIcon name="right" size={28} />
              </button>
              <div class="mc-title ot-value">{rangeTitle(days())}</div>
            </div>
            <div class="mc-grp">
              <button
                type="button"
                class={"mc-btn mc-icon mc-ghost" + (primary() ? " on" : "")}
                title={translate("Primary listing")}
                aria-label={translate("Primary listing")}
                aria-pressed={primary()}
                onClick={togglePrimary}
              >
                <CalIcon name="crown" size={28} />
              </button>
              <button type="button" class="mc-btn mc-icon mc-ghost" title={translate("Countries")} aria-label={translate("Countries")} onClick={openCountries}>
                <CalIcon name={countryMode() === "g20" ? "g20" : "globe"} size={28} />
              </button>
              <button type="button" class="mc-btn mc-clock" title={clockText()} aria-label={clockText()} onClick={(e) => setPop({ kind: "tz", anchor: e.currentTarget })}>
                <CalIcon name="clock" size={28} />
                <span class="ot-value">{clockText()}</span>
                <CalIcon name="chev" size={18} />
              </button>
              <button
                type="button"
                class="mc-btn mc-icon"
                title={translate(headerCollapsed() ? "Expand header" : "Collapse header")}
                aria-label={translate(headerCollapsed() ? "Expand header" : "Collapse header")}
                onClick={toggleHeader}
              >
                <CalIcon name="up" size={28} class={headerCollapsed() ? "mc-flip" : ""} />
              </button>
            </div>
          </div>

          <Show when={!headerCollapsed()}>
            <div class="mc-strip">
              <For each={days()}>
                {(day) => (
                  <button
                    type="button"
                    class={"mc-card" + (day === selected() ? " sel" : "")}
                    onClick={() => {
                      setSelected(day);
                      scrollToDay(day);
                    }}
                  >
                    <div class="mc-card-date">
                      <span class={day === today ? "tdy" : ""}>
                        {translateWith("{0} {1}", weekdayText(new Date(Date.parse(`${day}T00:00:00Z`)).getUTCDay()), String(Number(day.slice(8))))}
                      </span>
                    </div>
                    <For each={TABS}>
                      {(t) => (
                        <Show when={visibleCount(day, t) > 0}>
                          <div class="mc-stat">
                            <span class="mc-stat-name">{translate(TAB_LABEL[t])}</span>
                            <span>{visibleCount(day, t)}</span>
                          </div>
                        </Show>
                      )}
                    </For>
                  </button>
                )}
              </For>
            </div>
          </Show>

          <div class="mc-bar2">
            <div class="mc-tabs">
              <For each={TABS}>
                {(t) => (
                  <button type="button" class={"mc-pill" + (tab() === t ? " on" : "")} onClick={() => pickTab(t)}>
                    {translate(TAB_LABEL[t])}
                  </button>
                )}
              </For>
            </div>
            <Show when={tab() === "economic"}>
              <div class="mc-filters">
                <button
                  type="button"
                  class={"mc-btn mc-icon mc-ghost mc-high" + (high() ? " on" : "")}
                  title={translate(high() ? "Show all importance levels" : "Only high importance")}
                  aria-label={translate(high() ? "Show all importance levels" : "Only high importance")}
                  aria-pressed={high()}
                  onClick={toggleHigh}
                >
                  <CalIcon name={high() ? "barsFill" : "barsOutline"} size={24} />
                </button>
                <span class="mc-vr" />
                <button type="button" class="mc-btn mc-text" onClick={(e) => setPop({ kind: "cats", anchor: e.currentTarget })}>
                  <CalIcon name="list" size={28} />
                  <span>{categoriesLabel()}</span>
                  <CalIcon name="chev" size={18} />
                </button>
              </div>
            </Show>
          </div>

          <div class="mc-content" ref={contentEl}>
            <div
              class="mc-sticky"
              classList={{ sorted: sort()?.tab === tab(), past: activeDay() < today, today: activeDay() === today }}
              style={{ "grid-template-columns": def().tpl }}
            >
              <span class="mc-lab" style={{ "grid-column": `1 / ${def().lead + 1}` }}>{dayLongLabel(activeDay())}</span>
              <For each={def().heads}>
                {(head, i) => (
                  <button type="button" class={"mc-head" + (sort()?.tab === tab() && sort()?.col === i() ? " on" : "")} onClick={() => sortColumn(i())}>
                    {translate(head)}
                  </button>
                )}
              </For>
            </div>

            <For each={days()}>
              {(day) => {
                const list = () => byDay().get(day)?.[tab()] ?? [];
                return (
                  <section data-cal-day={day}>
                    <div class={"mc-sep" + (day < today ? " past" : "") + (day === today ? " today" : "")}>
                      {dayLongLabel(day)}
                    </div>
                    <Show
                      when={list().length > 0}
                      fallback={
                        <div class="mc-empty">
                          <CalIcon name="noev" size={18} />
                          <span>{translate("No events")}</span>
                        </div>
                      }
                    >
                      <For each={list()}>
                        {(event, index) => {
                          const id = markId(event);
                          const mark = () => marks()[id];
                          if (event.type === "economic") {
                            const prev = index() > 0 ? (list()[index() - 1] as EconomicEvent) : null;
                            const newTime = !prev || zonedTime(prev.ts, tz()) !== zonedTime(event.ts, tz());
                            const newCountry = newTime || prev.country !== event.country;
                            return (
                              <div class={"mc-row" + (index() === 0 ? " first" : "")} style={{ "grid-template-columns": TAB_DEFS.economic.tpl }}>
                                <div class={"mc-c mc-tm" + (newTime ? "" : " nb")}>{newTime ? zonedTime(event.ts, tz()) : ""}</div>
                                <div class={"mc-c mc-cn" + (newCountry ? "" : " nb")}>
                                  <Show when={newCountry}>
                                    <CountryFlag code={event.country} class="mc-flag" />
                                    <span data-no-translate>{MOCK_COUNTRIES.find((c) => c.code === event.country)?.name ?? event.country}</span>
                                  </Show>
                                </div>
                                <div class="mc-c mc-im">
                                  <span class={"mc-imp i" + event.importance}>
                                    <CalIcon name="bars" size={18} />
                                  </span>
                                </div>
                                <div class="mc-c mc-ev" data-no-translate>{event.name}</div>
                                <div class="mc-c mc-v"><b>{valueText(event.actual, event.unit)}</b></div>
                                <div class="mc-c mc-v">{valueText(event.forecast, event.unit)}</div>
                                <div class="mc-c mc-v">{valueText(event.prior, event.unit)}</div>
                              </div>
                            );
                          }
                          if (event.type === "earnings") {
                            const session = event.when === "Before open" ? "pre" : event.when === "After close" ? "post" : "unk";
                            return (
                              <div class="mc-earn">
                                <div class={"mc-row" + (index() === 0 ? " first" : "")} style={{ "grid-template-columns": TAB_DEFS.earnings.tpl }}>
                                  <div class="mc-c mc-sym">
                                    <button type="button" class={"mc-mark" + (mark() ? " marked" : "")} style={{ color: mark() ?? "" }} title={translate("Mark as important")} aria-label={translate("Mark as important")} onClick={(e) => openMark(event, e.currentTarget)}>
                                      <svg viewBox="0 0 14 12" width="14" height="12" aria-hidden="true">
                                        <path fill="currentColor" d="M14 12l-4-6 4-6H0v12z" />
                                      </svg>
                                    </button>
                                    <span class={"mc-sess " + session} title={event.when}>
                                      <CalIcon name={session === "pre" ? "pre" : session === "post" ? "post" : "clock"} size={18} />
                                    </span>
                                    <span
                                      class="mc-etm"
                                      title={
                                        event.ts
                                          ? `${dateLabel(zonedDay(event.ts, tz()))} ${zonedTime(event.ts, tz())} (${offsetLabel(tz())})`
                                          : undefined
                                      }
                                    >
                                      {event.ts ? zonedTime(event.ts, tz()) : "\u2014"}
                                    </span>
                                    <CountryFlag code={event.country} class="mc-flag" />
                                    <button type="button" class="mc-sym-link" onClick={() => onSymbol(event.symbol)}>
                                      <span class="mc-lg">{event.symbol[0] ?? "?"}</span>
                                      <b data-no-translate>{event.symbol}</b>
                                      <span class="mc-co" data-no-translate>{event.name}</span>
                                    </button>
                                  </div>
                                  <div class="mc-c mc-v">{usdValue(event.epsEstimate)}</div>
                                  <div class="mc-c mc-v">{usdValue(event.epsActual)}</div>
                                  <div class="mc-c mc-v"><SurpriseCell value={surprise(event.epsActual, event.epsEstimate)} /></div>
                                  <div class="mc-c mc-v"><BigCell value={event.revenueEstimate} /></div>
                                  <div class="mc-c mc-v"><BigCell value={event.revenueActual} /></div>
                                  <div class="mc-c mc-v"><SurpriseCell value={surprise(event.revenueActual, event.revenueEstimate)} /></div>
                                  <div class="mc-c mc-v"><BigCell value={event.marketCap} /></div>
                                </div>
                                <div class="mc-earn-foot">
                                  <Show when={props.onSymbolSelect}>
                                    <button type="button" class="mc-ebtn" onClick={() => onSymbol(event.symbol)}>
                                      <CalIcon name="doc" size={18} />
                                      {translate("Open in chart")}
                                    </button>
                                  </Show>
                                  <Show when={event.call}>
                                    {(call) => (
                                      <span class="mc-ebtn mu">
                                        {translateWith("Earnings call: {0}", `${monthDayLabel(zonedDay(call(), tz()))}, ${zonedTime(call(), tz())}`)}
                                      </span>
                                    )}
                                  </Show>
                                </div>
                              </div>
                            );
                          }
                          if (event.type === "dividends") {
                            const div = event as DividendEvent;
                            return (
                              <div class={"mc-row" + (index() === 0 ? " first" : "")} style={{ "grid-template-columns": TAB_DEFS.dividends.tpl }}>
                                <div class="mc-c mc-sym">
                                  <button type="button" class={"mc-mark" + (mark() ? " marked" : "")} style={{ color: mark() ?? "" }} title={translate("Mark as important")} aria-label={translate("Mark as important")} onClick={(e) => openMark(event, e.currentTarget)}>
                                    <svg viewBox="0 0 14 12" width="14" height="12" aria-hidden="true">
                                      <path fill="currentColor" d="M14 12l-4-6 4-6H0v12z" />
                                    </svg>
                                  </button>
                                  <button type="button" class="mc-sym-link" onClick={() => onSymbol(div.symbol)}>
                                    <span class="mc-lg">{div.symbol[0] ?? "?"}</span>
                                    <b data-no-translate>{div.symbol}</b>
                                    <span class="mc-co" data-no-translate>{div.name}</span>
                                  </button>
                                </div>
                                <div class="mc-c mc-v">{usdValue(div.amount, 3)}</div>
                                <div class="mc-c mc-v"><b>{dateLabel(div.day)}</b></div>
                                <div class="mc-c mc-v mu">{dateLabel(div.paymentDay)}</div>
                                <div class="mc-c mc-v">{percent(div.yield, 2)}</div>
                              </div>
                            );
                          }
                          const ipo = event as IpoEvent;
                          return (
                            <div class={"mc-row" + (index() === 0 ? " first" : "")} style={{ "grid-template-columns": TAB_DEFS.ipo.tpl }}>
                              <div class="mc-c mc-sym">
                                <button type="button" class={"mc-mark" + (mark() ? " marked" : "")} style={{ color: mark() ?? "" }} title={translate("Mark as important")} aria-label={translate("Mark as important")} onClick={(e) => openMark(event, e.currentTarget)}>
                                  <svg viewBox="0 0 14 12" width="14" height="12" aria-hidden="true">
                                    <path fill="currentColor" d="M14 12l-4-6 4-6H0v12z" />
                                  </svg>
                                </button>
                                <button type="button" class="mc-sym-link" onClick={() => onSymbol(ipo.symbol)}>
                                  <span class="mc-lg">{ipo.symbol[0] ?? "?"}</span>
                                  <b data-no-translate>{ipo.symbol}</b>
                                  <span class="mc-co" data-no-translate>{ipo.name}</span>
                                </button>
                              </div>
                              <div class="mc-c mc-v" data-no-translate>{ipo.exchange}</div>
                              <div class="mc-c mc-v" data-no-translate>{ipo.status}</div>
                              <div class="mc-c mc-v">{usdValue(ipo.price, 3)}</div>
                              <div class="mc-c mc-v">{shareCount(ipo.shares)}</div>
                              <div class="mc-c mc-v"><BigCell value={ipo.deal} /></div>
                              <div class="mc-c mc-v"><BigCell value={ipo.marketCap} /></div>
                            </div>
                          );
                        }}
                      </For>
                    </Show>
                  </section>
                );
              }}
            </For>
          </div>
        </div>
      </section>

      <Show when={pop()}>
        {(p) => (
          <CalendarPopover
            pop={p()}
            data={{ cats: cats(), setCatFilter, tz, setTz, setWeek, weekStart, marks, setMark }}
            onClose={() => setPop(null)}
          />
        )}
      </Show>

      <Show when={countriesOpen()}>
        <CountriesDialog
          draft={draftCodes()}
          query={countryQuery()}
          onQuery={setCountryQuery}
          onDraft={setDraftCodes}
          onApply={applyCountries}
          onClose={() => setCountriesOpen(false)}
        />
      </Show>
    </div>
  );
}

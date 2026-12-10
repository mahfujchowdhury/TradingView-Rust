/* The calendar's popovers (week picker, time zones, categories, mark colour)
 * and the countries dialog, portaled over the app. */
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";
import * as kv from "../../data/kv";
import { CALENDAR_TIMEZONES, G20_CODES, MOCK_CATEGORIES, MOCK_COUNTRIES, addDays, mondayOf, monthCells, offsetLabel, todayKey } from "../../data/market-calendar";
import { calendarTitle, calendarWeekdays } from "../../i18n/format";
import { translate } from "../../i18n/translator";
import { CountryFlag } from "../common/CountryFlag";
import { CalIcon } from "./CalIcon";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;
const TAGS = ["#f23645", "#2962ff", "#089981", "#f7b600", "#9c27b0", "#ff43a1", "#00bcd4"];
const ALL_CODES = new Set(MOCK_COUNTRIES.map((c) => c.code));

export type PopKind = "week" | "tz" | "cats" | "mark";
export type CalendarPop = { kind: PopKind; anchor: HTMLElement; markId?: string };

function startOfToday(): Date {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

type PopData = {
  cats: string[] | null;
  setCatFilter: (next: string[] | null) => void;
  tz: () => string;
  setTz: (next: string) => void;
  setWeek: (start: string, day?: string) => void;
  weekStart: () => string;
  marks: () => Record<string, string>;
  setMark: (id: string, color: string | null) => void;
};

export function CalendarPopover(props: { pop: CalendarPop; data: PopData; onClose: () => void }) {
  let el!: HTMLDivElement;
  let placed = false;
  const place = () => {
    if (placed || !el) return;
    placed = true;
    const r = props.pop.anchor.getBoundingClientRect();
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    let top = r.bottom + 8;
    if (top + h > document.documentElement.clientHeight - 8) top = Math.max(8, r.top - h - 8);
    el.style.top = `${top}px`;
    el.style.left = `${Math.max(8, Math.min(r.left, document.documentElement.clientWidth - w - 8))}px`;
    el.style.visibility = "";
  };
  onMount(() => {
    queueMicrotask(place);
    const onPress = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!el?.contains(t) && !props.pop.anchor.contains(t)) props.onClose();
    };
    document.addEventListener("mousedown", onPress, true);
    onCleanup(() => document.removeEventListener("mousedown", onPress, true));
  });

  return (
    <Portal>
      <div
        class={"mc-pop " + (props.pop.kind === "mark" ? "mc-tags" : "mc-menu")}
        ref={(node) => {
          el = node;
        }}
        style={{ visibility: "hidden" }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Show when={props.pop.kind === "mark"}>
          <For each={TAGS}>
            {(color) => (
              <button
                type="button"
                class={"mc-tag" + (props.pop.markId && props.data.marks()[props.pop.markId] === color ? " on" : "")}
                style={{ "--mc-tag": color }}
                aria-label={translate("Mark as important")}
                onClick={() => props.pop.markId && props.data.setMark(props.pop.markId, props.data.marks()[props.pop.markId] === color ? null : color)}
              />
            )}
          </For>
        </Show>
        <Show when={props.pop.kind === "tz"}>
          <For each={CALENDAR_TIMEZONES}>
            {(zone) => (
              <button
                type="button"
                class={"mc-mi" + (props.data.tz() === zone.id ? " on" : "")}
                onClick={() => {
                  props.data.setTz(zone.id);
                  kv.setItem("ot:calendar:timezone", zone.id);
                  props.onClose();
                }}
              >
                <span class="mc-ck">{props.data.tz() === zone.id ? <CalIcon name="check" size={20} /> : null}</span>
                <span data-no-translate>{`(${offsetLabel(zone.id)}) ${zone.label}`}</span>
              </button>
            )}
          </For>
        </Show>
        <Show when={props.pop.kind === "cats"}>
          <button type="button" class={"mc-mi sp" + (!props.data.cats ? " on" : "")} onClick={() => props.data.setCatFilter(null)}>
            <span class="mc-cb">
              <CalIcon name="check" size={16} />
            </span>
            <span>{translate("All categories")}</span>
          </button>
          <For each={MOCK_CATEGORIES}>
            {(cat) => {
              const selected = () => (props.data.cats ?? MOCK_CATEGORIES).includes(cat);
              return (
                <button
                  type="button"
                  class={"mc-mi" + (selected() ? " on" : "")}
                  onClick={() => {
                    const all = MOCK_CATEGORIES;
                    let next = (props.data.cats ?? [...all]).slice();
                    next = next.includes(cat) ? next.filter((x) => x !== cat) : next.concat(cat);
                    props.data.setCatFilter(!next.length || next.length === all.length ? null : next);
                  }}
                >
                  <span class="mc-cb">
                    <CalIcon name="check" size={16} />
                  </span>
                  <span data-no-translate>{cat}</span>
                </button>
              );
            }}
          </For>
        </Show>
        <Show when={props.pop.kind === "week"}>
          <WeekPicker week={props.data.weekStart()} start={props.data.setWeek} onClose={props.onClose} />
        </Show>
      </div>
    </Portal>
  );
}

function WeekPicker(props: { week: string; start: (start: string, day?: string) => void; onClose: () => void }) {
  const [y, m] = props.week.split("-").map(Number);
  const weekStart = props.week;
  const weekEnd = addDays(weekStart, 6);
  const start = startOfToday();
  const [view, setView] = createSignal({ y: Number.isFinite(y) ? y : start.getFullYear(), m: Number.isFinite(m) ? m - 1 : start.getMonth() });
  const cells = () => monthCells(view().y, view().m + 1);
  return (
    <div class="mc-week-picker">
      <div class="mc-mh">
        <button
          type="button"
          class="mc-nav"
          aria-label={translate("Previous month")}
          onClick={() => {
            const m = view().m - 1;
            setView({ y: m < 0 ? view().y - 1 : view().y, m: m < 0 ? 11 : m });
          }}
        >
          <CalIcon name="left" size={24} />
        </button>
        <span class="mc-mp ot-value">{calendarTitle(view().y, view().m + 1)}</span>
        <button
          type="button"
          class="mc-nav"
          aria-label={translate("Next month")}
          onClick={() => {
            const m = view().m + 1;
            setView({ y: m > 11 ? view().y + 1 : view().y, m: m > 11 ? 0 : m });
          }}
        >
          <CalIcon name="right" size={24} />
        </button>
      </div>
      <div class="mc-wd">
        <For each={calendarWeekdays(WEEKDAYS)}>{(w) => <span>{w}</span>}</For>
      </div>
      <div class="mc-cal">
        <For each={cells()}>
          {(iso) => {
            const p = iso.split("-").map(Number);
            const inMonth = p[1] === view().m + 1;
            const inWeek = iso >= weekStart && iso <= weekEnd;
            const edge = iso === weekStart || iso === weekEnd;
            return (
              <button
                type="button"
                class={"mc-dy" + (inMonth ? "" : " out") + (inWeek ? " w" : "") + (edge ? " e" : "") + (iso === todayKey() ? " t" : "")}
                onClick={() => {
                  props.start(mondayOf(iso), iso);
                  props.onClose();
                }}
              >
                <span>{p[2]}</span>
              </button>
            );
          }}
        </For>
      </div>
    </div>
  );
}

export function CountriesDialog(props: {
  draft: Set<string>;
  query: string;
  onQuery: (q: string) => void;
  onDraft: (next: Set<string>) => void;
  onApply: () => void;
  onClose: () => void;
}) {
  let input!: HTMLInputElement;
  onMount(() => input?.focus());
  const regions = createMemo(() => {
    const q = props.query.trim().toLowerCase();
    const order: string[] = [];
    const by = new Map<string, typeof MOCK_COUNTRIES>();
    for (const c of MOCK_COUNTRIES) {
      if (q && !c.name.toLowerCase().includes(q)) continue;
      let list = by.get(c.region);
      if (!list) {
        list = [];
        by.set(c.region, list);
        order.push(c.region);
      }
      list.push(c);
    }
    return order.map((region) => ({ region, countries: by.get(region) ?? [] }));
  });
  const isWorld = () => props.draft.size === ALL_CODES.size;
  const isG20 = () => props.draft.size === G20_CODES.length && G20_CODES.every((c) => props.draft.has(c));
  return (
    <Portal>
      <div class="mc-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
        <div class="mc-modal" role="dialog" aria-modal="true" aria-label={translate("Select countries")}>
          <div class="mc-mhead">
            <h2>{translate("Select countries")}</h2>
            <button type="button" class="mc-x" aria-label={translate("Close")} onClick={props.onClose}>
              <CalIcon name="close" size={28} />
            </button>
          </div>
          <div class="mc-search">
            <CalIcon name="search" size={28} />
            <input ref={input} value={props.query} placeholder={translate("Search")} aria-label={translate("Search")} onInput={(e) => props.onQuery(e.currentTarget.value)} />
          </div>
          <div class="mc-clist">
            <Show when={!props.query.trim()}>
              <div class="mc-presets">
                <button type="button" class={"mc-ci" + (isWorld() ? " on" : "")} onClick={() => props.onDraft(new Set(ALL_CODES))}>
                  <CalIcon name="globe" size={28} />
                  <span>{translate("Entire world")}</span>
                </button>
                <button type="button" class={"mc-ci" + (isG20() ? " on" : "")} onClick={() => props.onDraft(new Set(G20_CODES))}>
                  <CalIcon name="g20" size={28} />
                  <span>{translate("Top 20 economies")}</span>
                </button>
              </div>
            </Show>
            <For each={regions()}>
              {(group) => (
                <>
                  <div class="mc-rg" data-no-translate>{group.region}</div>
                  <div class="mc-cols">
                    <For each={group.countries}>
                      {(country) => (
                        <button
                          type="button"
                          class={"mc-ci" + (props.draft.has(country.code) ? " on" : "")}
                          onClick={() => {
                            const next = new Set(props.draft);
                            if (next.has(country.code)) next.delete(country.code);
                            else next.add(country.code);
                            props.onDraft(next);
                          }}
                        >
                          <CountryFlag code={country.code} class="mc-flag" />
                          <span data-no-translate>{country.name}</span>
                        </button>
                      )}
                    </For>
                  </div>
                </>
              )}
            </For>
            <Show when={regions().length === 0}>
              <div class="mc-empty">{translate("No countries found")}</div>
            </Show>
          </div>
          <div class="mc-mfoot">
            <button type="button" class="mc-btn" onClick={props.onClose}>
              {translate("Cancel")}
            </button>
            <button type="button" class="mc-btn mc-dark" onClick={props.onApply}>
              {translate("Apply")}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

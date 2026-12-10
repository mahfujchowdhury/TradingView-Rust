/*
 * Yield Curves: the country curves over tenors, in the Screener's right split
 * view (or its overlay and full screen). The panel shell (resizer, split /
 * overlay, collapse, full screen, close) is the Screener's, as Macro Maps'.
 *
 * The chart is the app's FerroChart engine (FerroPlot: a non-time x axis),
 * themed by the app's chart tokens. The demo data lives in
 * src/data/yield-curves/mock.ts: that is the file to replace with live curves.
 */
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, untrack } from "solid-js";
import { Portal } from "solid-js/web";
import { FerroPlot, type Mark } from "@ferrochart/core";
import { Icon } from "../../components/Icon";
import { saveFile } from "../../data/save-file";
import * as kv from "../../data/kv";
import {
  CURVE_COLORS,
  KEY_TENOR_INDICES,
  MOCK_COUNTRIES,
  TENORS,
  TENOR_LABELS,
  TENOR_MONTHS,
  countryRegions,
  curveSeeds,
  demoCurve,
  demoHistory,
  dayLabel,
  heatBucket,
  hexRgb,
  liveCurves,
  relativeDates,
  todayIso,
} from "../../data/yield-curves";
import type { CurveRow } from "../../data/yield-curves";
import {
  YIELD_CURVES_MIN_WIDTH,
  YIELD_CURVES_OVERLAY_MIN_WIDTH,
  yieldCurvesPanel,
} from "../../data/yield-curves-store";
import { numberText, englishNumber, calendarWeekdays, calendarTitle } from "../../i18n/format";
import { translate, translateWith } from "../../i18n/translator";
import { CountryFlag } from "../common/CountryFlag";
import { YieldIcon } from "./YieldIcon";

type DatePick = { index: number; tab: "rel" | "spec"; rel: number; day: string; viewY: number; viewM: number };

const ALL_TENORS = TENORS.map((_, i) => i);
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;
const pad = (n: number) => String(n).padStart(2, "0");

const value3 = (v: number): string => numberText(v, { minimumFractionDigits: 3, maximumFractionDigits: 3 });

function parseNumber(text: string): number {
  const t = englishNumber(text.replace("%", "").trim());
  const n = Number.parseFloat(t);
  return Number.isFinite(n) ? n : NaN;
}

function rowColor(index: number): string {
  return CURVE_COLORS[index % CURVE_COLORS.length];
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function isoOfDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function monthCells(year: number, month: number): (string | null)[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(isoOfDate(new Date(year, month, d)));
  return cells;
}

export function YieldCurvesPanel() {
  let root!: HTMLDivElement;
  let canvasEl!: HTMLCanvasElement;
  let plot: FerroPlot | null = null;
  let marks: Mark[] = [];
  let buildGen = 0;
  let nextId = 1000;

  const seeds = curveSeeds();
  const [rows, setRows] = createSignal<CurveRow[]>(seeds);
  const [history] = createSignal<Record<string, number[]>>(demoHistory(seeds));
  /** Today's live curves by country, once the bridge answered (empty without one). */
  const [live, setLive] = createSignal<Record<string, number[]>>({});
  const [keyTenors, setKeyTenors] = createSignal(kv.getItem("ot:yield-curves:key-tenors") !== "0");
  const [proportional, setProportional] = createSignal(kv.getItem("ot:yield-curves:scale") === "tenor");
  const [heatmap, setHeatmap] = createSignal(kv.getItem("ot:yield-curves:heatmap") !== "0");
  const [legendCollapsed, setLegendCollapsed] = createSignal(false);
  const [selected, setSelected] = createSignal<number | null>(null);
  const [hotRow, setHotRow] = createSignal<number | null>(null);
  const [hotCell, setHotCell] = createSignal<number | null>(null);
  const [dataTick, setDataTick] = createSignal(0);
  const tab = () => "chart" as const;
  const [tableMode, setTableMode] = createSignal<"normal" | "collapsed" | "maximized">("normal");
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const [pickerQuery, setPickerQuery] = createSignal("");
  const [removeAt, setRemoveAt] = createSignal<number | null>(null);
  const [pick, setPick] = createSignal<DatePick | null>(null);
  const [pickAnchor, setPickAnchor] = createSignal<HTMLElement | null>(null);
  const [themeTick, setThemeTick] = createSignal(0);
  const [mounted, setMounted] = createSignal(false);

  const overlay = () => yieldCurvesPanel.mode() === "overlay";
  const activeIndices = () => (keyTenors() ? [...KEY_TENOR_INDICES] : ALL_TENORS);

  /** The x of a tenor in the plot: its month on the tenor scale, its place in the shown tenors otherwise. */
  const xOf = (tenor: number): number => (proportional() ? TENOR_MONTHS[tenor] : activeIndices().indexOf(tenor));

  const overallWidth = () =>
    yieldCurvesPanel.overlayWidth() ?? Math.max(YIELD_CURVES_OVERLAY_MIN_WIDTH, Math.round(document.documentElement.clientWidth / 2));

  function destroyChart(): void {
    buildGen++;
    try {
      plot?.destroy();
    } catch {
      /* already gone */
    }
    plot = null;
    marks = [];
  }

  /** (Re)creates the plot and its marks; reads the rows untracked so edits do not rebuild it. */
  async function buildChart(): Promise<void> {
    if (!mounted() || !canvasEl || tab() !== "chart") return;
    const gen = ++buildGen;
    try {
      plot?.destroy();
    } catch {
      /* already gone */
    }
    plot = null;
    marks = [];
    const dark = document.documentElement.classList.contains("theme-dark");
    let next: FerroPlot;
    try {
      next = await FerroPlot.create(canvasEl, {
        theme: dark ? "dark" : "light",
        crosshair: true,
        hoverHighlight: false,
        attributionLogo: false,
      });
    } catch (error) {
      console.warn("[yield-curves] chart:", error);
      return;
    }
    if (gen !== buildGen) {
      next.destroy();
      return;
    }
    plot = next;
    configureAxes();
    addMarks();
    plot.fit();
    plot.on("hover", ({ hit }) => {
      if (!hit) {
        setSelected(null);
        return;
      }
      const tenor = activeIndices()[hit.index];
      setSelected(tenor ?? null);
    });
  }

  function configureAxes(): void {
    if (!plot) return;
    const indices = activeIndices();
    const x = plot.axis("x");
    x.applyOptions({
      type: proportional() ? "linear" : "category",
      visible: true,
      grid: true,
      title: null,
      format: proportional() ? { type: "fixed", decimals: 0 } : "auto",
    });
    if (!proportional()) x.setCategories(indices.map((i) => TENOR_LABELS[i]));
    plot.axis("left").applyOptions({ visible: true, title: null, format: { type: "percent", decimals: 1 }, grid: true });
    plot.axis("right").applyOptions({ visible: false });
  }

  function addMarks(): void {
    if (!plot) return;
    const indices = activeIndices();
    const hot = hotRow();
    const rs = rows();
    marks = rs.map((row, i) => {
      const mark = plot!.addMark("line", {
        color: rowColor(i),
        lineWidth: (hot == null ? i === 0 : hot === i) ? 3 : 1,
        yAxis: "left",
        pointSize: i === 0 ? 8 : 6,
        visible: row.on,
      });
      mark.setData({ x: indices.map((t) => xOf(t)), y: indices.map((t) => row.values[t]) });
      return mark;
    });
  }

  function refreshMarks(): void {
    if (!plot) return;
    const indices = activeIndices();
    const hot = hotRow();
    rows().forEach((row, i) => {
      const mark = marks[i];
      if (!mark) return;
      mark.setData({ x: indices.map((t) => xOf(t)), y: indices.map((t) => row.values[t]) });
      mark.applyOptions({
        color: rowColor(i),
        visible: row.on,
        lineWidth: (hot == null ? i === 0 : hot === i) ? 3 : 1,
        pointSize: i === 0 ? 8 : 6,
      });
    });
  }

  function rebuildChart(): void {
    void buildChart();
  }

  function patchRow(index: number, patch: Partial<CurveRow>): void {
    setRows(rows().map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function toggleRow(index: number): void {
    const row = rows()[index];
    if (!row) return;
    setRows(rows().map((r, i) => (i === index ? { ...r, on: !r.on } : r)));
    queueMicrotask(refreshMarks);
  }

  function cloneRow(index: number): void {
    const source = rows()[index];
    if (!source) return;
    addRow({ ...source, id: `yc_${nextId++}`, name: "Copy", values: [...source.values] });
  }

  function addRow(row: CurveRow): void {
    setRows([...rows(), row]);
    queueMicrotask(rebuildChart);
  }

  function removeRow(index: number): void {
    setRows(rows().filter((_, i) => i !== index));
    queueMicrotask(rebuildChart);
  }

  function setValue(index: number, tenor: number, value: number): void {
    const row = rows()[index];
    if (!row || !Number.isFinite(value)) return;
    row.values[tenor] = value;
    setSelected(tenor);
    setDataTick((n) => n + 1);
    refreshMarks();
  }

  function chooseCountry(code: string): void {
    const country = MOCK_COUNTRIES.find((c) => c.code === code);
    if (!country) return;
    const us = rows().find((r) => r.code === "US");
    const values =
      live()[code] ?? (code === "US" && us ? [...us.values] : demoCurve(country.name, country.shortRate, country.longRate));
    addRow({
      id: `yc_${nextId++}`,
      code,
      country: country.name,
      name: "Current",
      date: rows()[0]?.date ?? todayIso(),
      on: true,
      values,
    });
    setPickerOpen(false);
    setPickerQuery("");
  }

  function openPick(index: number, anchor: HTMLElement): void {
    const row = rows()[index];
    if (!row) return;
    const rel = relativeDates();
    const relIndex = rel.findIndex((o) => o.iso === row.date);
    const [y, m] = row.date.split("-").map(Number);
    setPick({
      index,
      tab: relIndex >= 0 ? "rel" : "spec",
      rel: relIndex >= 0 ? relIndex : 0,
      day: row.date,
      viewY: y,
      viewM: (m ?? 1) - 1,
    });
    setPickAnchor(anchor);
  }

  function applyPick(): void {
    const p = pick();
    if (!p) return;
    const row = rows()[p.index];
    if (!row) return;
    const rel = relativeDates();
    let iso = p.day;
    let name = "";
    if (p.tab === "rel") {
      const option = rel[p.rel];
      iso = option.iso;
      name = option.label;
    } else if (isoOfDate(startOfDay(new Date())) === iso) {
      name = "Current";
    }
    const stored = history();
    stored[row.date] = [...row.values];
    patchRow(p.index, { date: iso, name });
    if (stored[iso] && (row.code || "US") === "US") {
      const values = [...stored[iso]];
      setRows(rows().map((r, i) => (i === p.index ? { ...r, values } : r)));
    }
    setPick(null);
    queueMicrotask(refreshMarks);
  }

  const activeRows = createMemo(() => rows().filter((r) => r.on));
  const heatOf = (row: CurveRow) => heatBucket(row.values);
  const visibleRows = () => rows().filter((r) => r.on);

  createEffect(() => {
    mounted();
    tab();
    keyTenors();
    proportional();
    themeTick();
    if (!mounted()) return;
    if (tab() !== "chart") {
      untrack(destroyChart);
      return;
    }
    untrack(rebuildChart);
  });
  createEffect(() => {
    if (selected() != null && !activeIndices().includes(selected()!)) setSelected(null);
  });
  createEffect(() => {
    dataTick();
    void rows();
    void selected();
  });

  // Today's curves are the bridge's; the past dates of the comparison stay demo.
  onMount(() => {
    let gone = false;
    void liveCurves(MOCK_COUNTRIES.map((c) => c.code)).then((m) => {
      if (gone || !m) return;
      setLive(m);
      setRows((rs) => rs.map((r) => (r.name === "Current" && m[r.code] ? { ...r, values: m[r.code] } : r)));
    });
    onCleanup(() => (gone = true));
  });

  onMount(() => {
    setMounted(true);
    const observer = new MutationObserver(() => setThemeTick((n) => n + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (pick()) {
        e.preventDefault();
        setPick(null);
        return;
      }
      if (pickerOpen()) {
        e.preventDefault();
        setPickerOpen(false);
        return;
      }
      if (removeAt() != null) {
        e.preventDefault();
        setRemoveAt(null);
        return;
      }
      if (yieldCurvesPanel.fullscreen()) {
        e.preventDefault();
        yieldCurvesPanel.setFullscreen(false);
        return;
      }
      if (overlay()) {
        e.preventDefault();
        yieldCurvesPanel.setOpen(false);
      }
    };
    const onPress = (e: MouseEvent) => {
      if (settingsOpen() && !(e.target as HTMLElement | null)?.closest(".yc-settings")) setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPress);
    onCleanup(() => {
      observer.disconnect();
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPress);
      destroyChart();
    });
  });

  function beginResize(e: MouseEvent): void {
    e.preventDefault();
    const startX = e.clientX;
    const over = overlay();
    const startW = over ? overallWidth() : yieldCurvesPanel.width();
    const set = (px: number, commit = false) =>
      over ? yieldCurvesPanel.setOverlayWidth(px, commit) : yieldCurvesPanel.setWidth(px, commit);
    const maxW = () =>
      Math.max(over ? YIELD_CURVES_OVERLAY_MIN_WIDTH : YIELD_CURVES_MIN_WIDTH, document.documentElement.clientWidth - (over ? 100 : 360));
    const onMove = (ev: MouseEvent) => set(Math.min(maxW(), startW + (startX - ev.clientX)));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      set(over ? overallWidth() : yieldCurvesPanel.width(), true);
    };
    document.body.style.cursor = "ew-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  async function savePng(): Promise<void> {
    if (!plot) return;
    try {
      const blob = await plot.toBlob("image/png");
      await saveFile("yield-curves.png", blob, "image/png");
    } catch (error) {
      console.warn("[yield-curves] snapshot:", error);
    }
  }

  const setSetting = (key: string, value: boolean) => kv.setItem(key, value ? "1" : "0");

  function chooseScale(tenorScale: boolean): void {
    setProportional(tenorScale);
    kv.setItem("ot:yield-curves:scale", tenorScale ? "tenor" : "linear");
    setSelected(null);
  }

  function toggleKeyTenors(): void {
    const next = !keyTenors();
    setKeyTenors(next);
    setSetting("ot:yield-curves:key-tenors", next);
    setSelected(null);
  }

  function toggleHeatmap(): void {
    const next = !heatmap();
    setHeatmap(next);
    setSetting("ot:yield-curves:heatmap", next);
  }

  return (
    <div
      class="scr-split yc-split"
      classList={{ "is-fullscreen": yieldCurvesPanel.fullscreen(), "is-overlay": overlay() }}
      style={
        overlay()
          ? { width: `${overallWidth()}px` }
          : yieldCurvesPanel.fullscreen()
            ? undefined
            : { width: `${yieldCurvesPanel.width()}px` }
      }
    >
      <Show when={!yieldCurvesPanel.fullscreen()}>
        <div class="scr-resizer" role="separator" aria-orientation="vertical" onMouseDown={beginResize} />
      </Show>
      <section class="scr-panel" aria-label="Yield Curves">
        <header class="scr-panel-header">
          <div class="scr-panel-title-block">
            <Show when={!yieldCurvesPanel.fullscreen()}>
              <button
                type="button"
                class="scr-light-btn scr-light-btn--ghost is-icon-only"
                title={overlay() ? "Move overlay to split-view" : "Move split-view to overlay"}
                aria-label={overlay() ? "Move overlay to split-view" : "Move split-view to overlay"}
                onClick={() => yieldCurvesPanel.setMode(overlay() ? "split" : "overlay")}
              >
                <Icon name={overlay() ? "scr-overlay-to-split" : "scr-split-to-overlay"} size={28} />
              </button>
            </Show>
            <div class="scr-panel-title">{translate("Yield Curves")}</div>
          </div>
          <div class="scr-panel-buttons">
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              title={translate("Collapse panel")}
              aria-label={translate("Collapse panel")}
              onClick={() => yieldCurvesPanel.collapse()}
            >
              <Icon name="st-footer-collapse-panel" size={28} />
            </button>
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              title={yieldCurvesPanel.fullscreen() ? translate("Restore panel") : translate("Fullscreen mode")}
              aria-label={yieldCurvesPanel.fullscreen() ? translate("Restore panel") : translate("Fullscreen mode")}
              onClick={() => {
                // Fullscreen is a split-view state: from the overlay, leave it first.
                if (overlay()) yieldCurvesPanel.setMode("split");
                yieldCurvesPanel.setFullscreen(!yieldCurvesPanel.fullscreen());
              }}
            >
              <Icon name={yieldCurvesPanel.fullscreen() ? "scr-panel-restore" : "scr-panel-fullscreen"} size={28} />
            </button>
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              title={translate("Close")}
              aria-label={translate("Close")}
              onClick={() => yieldCurvesPanel.setOpen(false)}
            >
              <Icon name="scr-panel-close" size={28} />
            </button>
          </div>
        </header>

        <div
          class="scr-body yc-app"
          classList={{ "is-table-collapsed": tableMode() === "collapsed", "is-table-maximized": tableMode() === "maximized" }}
          ref={root}
        >
          <div class="yc-bar">
            <div class="yc-tabs">
              <button type="button" class="yc-tab on">
                {translate("Chart")}
              </button>
              <button type="button" class="yc-tab">
                {translate("Map")}
              </button>
            </div>
            <div class="yc-actions">
              <div class="yc-settings">
                <button
                  type="button"
                  class="yc-ib"
                  title={translate("Settings")}
                  aria-label={translate("Settings")}
                  onClick={() => setSettingsOpen((o) => !o)}
                >
                  <YieldIcon name="settings" />
                </button>
                <Show when={settingsOpen()}>
                  <div class="yc-menu" role="menu">
                    <button type="button" class="yc-mi" role="menuitemcheckbox" aria-checked={keyTenors()} onClick={toggleKeyTenors}>
                      <span>{translate("Key tenors")}</span>
                      <i class={"yc-sw" + (keyTenors() ? " on" : "")} />
                    </button>
                    <div class="yc-menu-sep" />
                    <div class="yc-ml">{translate("Scale settings")}</div>
                    <button
                      type="button"
                      class={"yc-mi" + (proportional() ? " sel" : "")}
                      role="menuitemradio"
                      aria-checked={proportional()}
                      onClick={() => chooseScale(true)}
                    >
                      <YieldIcon name="tenor" size={20} />
                      <span>{translate("Tenor scale")}</span>
                    </button>
                    <button
                      type="button"
                      class={"yc-mi" + (!proportional() ? " sel" : "")}
                      role="menuitemradio"
                      aria-checked={!proportional()}
                      onClick={() => chooseScale(false)}
                    >
                      <YieldIcon name="linear" size={20} />
                      <span>{translate("Linear scale")}</span>
                    </button>
                    <div class="yc-menu-sep" />
                    <div class="yc-ml">{translate("Table settings")}</div>
                    <button type="button" class="yc-mi" role="menuitemcheckbox" aria-checked={heatmap()} onClick={toggleHeatmap}>
                      <span>{translate("Heatmap mode")}</span>
                      <i class={"yc-sw" + (heatmap() ? " on" : "")} />
                    </button>
                  </div>
                </Show>
              </div>
              <button type="button" class="yc-ib" title={translate("Download and share")} aria-label={translate("Download and share")} onClick={() => void savePng()}>
                <YieldIcon name="share" />
              </button>
            </div>
          </div>

          <Show when={tab() === "chart"}>
            <div class="yc-chartbox" classList={{ "is-hidden": tableMode() === "maximized" }}>
              <div class="yc-legend">
                <Show when={!legendCollapsed()}>
                  <For each={visibleRows()}>
                    {(row) => {
                      const index = () => rows().indexOf(row);
                      return (
                        <div
                          class={"yc-lg" + (hotRow() === index() ? " hot" : "")}
                          style={{ "--yc-c": rowColor(index()) }}
                          onMouseEnter={() => {
                            setHotRow(index());
                            refreshMarks();
                          }}
                          onMouseLeave={() => {
                            setHotRow(null);
                            refreshMarks();
                          }}
                        >
                          <span class="yc-mark" classList={{ main: index() === 0 }} style={{ color: rowColor(index()) }} />
                          <span data-no-translate>{row.country}</span>
                          <span>∙</span>
                          <span data-no-translate>{row.name || dayLabel(row.date)}</span>
                          <Show when={selected() != null}>
                            <span style={{ color: rowColor(index()) }}>{value3(row.values[selected()!])}%</span>
                          </Show>
                        </div>
                      );
                    }}
                  </For>
                </Show>
                <Show when={activeRows().length > 0}>
                  <button
                    type="button"
                    class={"yc-legend-toggle" + (legendCollapsed() ? " c" : "")}
                    aria-label={translate(legendCollapsed() ? "Expand legend" : "Collapse legend")}
                    onClick={() => setLegendCollapsed((c) => !c)}
                  >
                    <Show
                      when={legendCollapsed()}
                      fallback={
                        <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true">
                          <path fill="currentColor" d="M3.5 9.42c.24.28.65.3.92.07L7.5 6.86l3.08 2.63a.65.65 0 1 0 .84-.98L7.5 5.14 3.58 8.51a.65.65 0 0 0-.07.91z" />
                        </svg>
                      }
                    >
                      <span>{activeRows().length}</span>
                      <svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true">
                        <path fill="currentColor" d="M3.5 5.58c.24-.28.65-.3.92-.07L7.5 8.14l3.08-2.63a.65.65 0 1 1 .84.98L7.5 9.86 3.58 6.49a.65.65 0 0 1-.07-.91z" />
                      </svg>
                    </Show>
                  </button>
                </Show>
              </div>
              <div class="yc-chart">
                <canvas ref={canvasEl} class="yc-canvas" />
              </div>
            </div>
          </Show>

          <Show when={tab() === "chart"}>
            <div class="yc-table-head">
              <h2>{translate("Compare yields")}</h2>
              <div class="yc-table-buttons">
                <button
                  type="button"
                  class="yc-ib"
                  title={translate(tableMode() === "collapsed" ? "Expand table" : "Collapse table")}
                  aria-label={translate(tableMode() === "collapsed" ? "Expand table" : "Collapse table")}
                  onClick={() => {
                    setTableMode(tableMode() === "collapsed" ? "normal" : "collapsed");
                    queueMicrotask(() => {
                      refreshMarks();
                      plot?.fit();
                    });
                  }}
                >
                  <YieldIcon name={tableMode() === "collapsed" ? "up" : "dn"} />
                </button>
                <button
                  type="button"
                  class="yc-ib"
                  title={translate(tableMode() === "maximized" ? "Minimize table" : "Maximize table")}
                  aria-label={translate(tableMode() === "maximized" ? "Minimize table" : "Maximize table")}
                  onClick={() => {
                    setTableMode(tableMode() === "maximized" ? "normal" : "maximized");
                    queueMicrotask(() => {
                      refreshMarks();
                      plot?.fit();
                    });
                  }}
                >
                  <YieldIcon name={tableMode() === "maximized" ? "mn" : "mx"} />
                </button>
              </div>
            </div>

            <Show when={tableMode() !== "collapsed"}>
              <div class="yc-table-scroll">
                <div
                  class="yc-grid"
                  style={{ "grid-template-columns": `200px 215px repeat(${activeIndices().length}, minmax(86px, 1fr)) 84px` }}
                >
                  <div class="yc-h yc-l">{translate("Country")}</div>
                  <div class="yc-h yc-l">{translate("On date")}</div>
                  <For each={activeIndices()}>
                    {(tenor) => <div class={"yc-h yc-num" + (selected() === tenor ? " sel" : "")}>{TENORS[tenor]}</div>}
                  </For>
                  <div class="yc-h" />
                  <For each={rows()}>
                    {(row, index) => {
                      const number = () => index();
                      const bucket = heatOf(row);
                      return (
                        <>
                          <div class={"yc-cell yc-country" + (hotRow() === number() ? " row-hot" : "")}>
                            <div class="yc-country-in">
                              <button
                                type="button"
                                class={"yc-check" + (row.on ? "" : " off")}
                                style={{
                                  "background-color": rowColor(number()),
                                  "border-color": rowColor(number()),
                                  opacity: number() > 0 ? "0.55" : "1",
                                }}
                                role="checkbox"
                                aria-checked={row.on}
                                aria-label={translate(row.on ? "Hide curve" : "Show curve")}
                                onClick={() => toggleRow(number())}
                              >
                                <svg width="11" height="9" viewBox="0 0 11 9" fill="none" aria-hidden="true">
                                  <path stroke="currentColor" stroke-width="2" d="M0.999878 4L3.99988 7L9.99988 1" />
                                </svg>
                              </button>
                              <CountryFlag code={row.code || "US"} class="yc-flag" />
                              <span data-no-translate>{row.country || "USA"}</span>
                            </div>
                          </div>
                          <div class={"yc-cell" + (hotRow() === number() ? " row-hot" : "")}>
                            <button type="button" class="yc-date" onClick={(e) => openPick(number(), e.currentTarget)}>
                              <Show when={row.name === "Current"}>
                                <b>{translate("Current")}:</b>
                              </Show>
                              <Show when={row.name && row.name !== "Current"}>
                                <span>{translate(row.name)}{":"}</span>
                              </Show>
                              <span class="ot-value">{dayLabel(row.date)}</span>
                              <YieldIcon name="car" size={18} />
                            </button>
                          </div>
                          <For each={activeIndices()}>
                            {(tenor) => (
                              <div
                                class={
                                  "yc-cell yc-num yc-editable" +
                                  (selected() === tenor ? " col-sel" : "") +
                                  (selected() === tenor && number() === rows().length - 1 ? " col-last" : "") +
                                  (hotRow() === number() ? " row-hot" : "") +
                                  (hotCell() === tenor && hotRow() === number() ? " cell-hot" : "")
                                }
                                contentEditable={"plaintext-only" as unknown as boolean}
                                spellcheck={false}
                                style={
                                  heatmap()
                                    ? { "background-color": `rgba(${hexRgb(rowColor(number()))}, ${bucket(row.values[tenor]).toFixed(1)})` }
                                    : undefined
                                }
                                onFocus={() => setSelected(tenor)}
                                onInput={(e) => setValue(number(), tenor, parseNumber(e.currentTarget.textContent ?? ""))}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    e.currentTarget.blur();
                                  }
                                }}
                                onMouseEnter={() => {
                                  setHotRow(number());
                                  setHotCell(tenor);
                                  setSelected(tenor);
                                }}
                                onMouseLeave={() => setHotCell(null)}
                              >
                                {value3(row.values[tenor])}%
                              </div>
                            )}
                          </For>
                          <div class={"yc-cell yc-row-actions" + (hotRow() === number() ? " row-hot" : "")}>
                            <button type="button" class="yc-row-btn" title={translate("Clone")} aria-label={translate("Clone")} onClick={() => cloneRow(number())}>
                              <YieldIcon name="cp" size={18} />
                            </button>
                            <button
                              type="button"
                              class="yc-row-btn"
                              title={translate("Remove")}
                              aria-label={translate("Remove")}
                              onClick={() => setRemoveAt(number())}
                              disabled={rows().length <= 1}
                            >
                              <YieldIcon name="rm" size={18} />
                            </button>
                          </div>
                        </>
                      );
                    }}
                  </For>
                </div>
              </div>
            </Show>

            <Show when={tableMode() !== "collapsed"}>
              <button type="button" class="yc-add" onClick={() => setPickerOpen(true)}>
                <YieldIcon name="add" />
                {translate("Add")}
              </button>
            </Show>
          </Show>
        </div>
      </section>

      <Show when={pickerOpen()}>
        <CountryPicker
          query={pickerQuery()}
          onQuery={setPickerQuery}
          onPick={chooseCountry}
          onClose={() => {
            setPickerOpen(false);
            setPickerQuery("");
          }}
        />
      </Show>

      <Show when={removeAt() != null}>
        <RemoveDialog
          onCancel={() => setRemoveAt(null)}
          onRemove={() => {
            const i = removeAt();
            setRemoveAt(null);
            if (i != null) removeRow(i);
          }}
        />
      </Show>

      <Show when={pick()}>
        {(p) => (
          <DatePicker
            pick={p()}
            anchor={pickAnchor()}
            hasHistory={(iso) => !!history()[iso]}
            onPick={(next) => setPick(next)}
            onApply={applyPick}
            onClose={() => setPick(null)}
          />
        )}
      </Show>
    </div>
  );
}

/* ── Date picker ─────────────────────────────────────────────────────────── */

function DatePicker(props: {
  pick: DatePick;
  anchor: HTMLElement | null;
  hasHistory: (iso: string) => boolean;
  onPick: (p: DatePick) => void;
  onApply: () => void;
  onClose: () => void;
}) {
  let el!: HTMLDivElement;
  let placed = false;
  const today = isoOfDate(startOfDay(new Date()));
  const rel = relativeDates();

  const place = () => {
    if (placed || !props.anchor || !el) return;
    placed = true;
    const r = props.anchor.getBoundingClientRect();
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    let top = r.bottom + 6;
    if (top + h > document.documentElement.clientHeight - 8) top = Math.max(8, r.top - h - 6);
    el.style.top = `${top}px`;
    el.style.left = `${Math.max(8, Math.min(r.left, document.documentElement.clientWidth - w - 8))}px`;
    el.style.visibility = "";
  };

  const cells = () => monthCells(props.pick.viewY, props.pick.viewM);
  const nextMonthOk = () => new Date(props.pick.viewY, props.pick.viewM + 1, 1) <= new Date();

  return (
    <Portal>
      <div
        ref={(node) => {
          el = node;
          queueMicrotask(place);
        }}
        class="yc-dp"
        style={{ visibility: "hidden" }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div class="yc-seg">
          <button type="button" class={props.pick.tab === "rel" ? "on" : ""} onClick={() => props.onPick({ ...props.pick, tab: "rel" })}>
            {translate("Relative")}
          </button>
          <button type="button" class={props.pick.tab === "spec" ? "on" : ""} onClick={() => props.onPick({ ...props.pick, tab: "spec" })}>
            {translate("Specific")}
          </button>
        </div>
        <Show when={props.pick.tab === "rel"}>
          <For each={rel}>
            {(option, i) => (
              <button type="button" class="yc-ro" onClick={() => props.onPick({ ...props.pick, rel: i() })}>
                <i class={"yc-rd" + (props.pick.rel === i() ? " on" : "")} />
                <span>{translate(option.label)}</span>
                <em class="ot-value">{dayLabel(option.iso)}</em>
              </button>
            )}
          </For>
          <Show when={!props.hasHistory(rel[props.pick.rel]?.iso ?? "")}>
            <div class="yc-hint">{translate("No stored yields for this date. Edit the values in the table.")}</div>
          </Show>
          <button type="button" class="yc-go" onClick={props.onApply}>
            {translateWith("Select {0}", translate(rel[props.pick.rel]?.label ?? "Current"))}
          </button>
        </Show>
        <Show when={props.pick.tab === "spec"}>
          <div class="yc-mh">
            <button
              type="button"
              class="yc-nav"
              aria-label={translate("Previous month")}
              onClick={() => {
                const m = props.pick.viewM - 1;
                props.onPick({ ...props.pick, viewM: m < 0 ? 11 : m, viewY: m < 0 ? props.pick.viewY - 1 : props.pick.viewY });
              }}
            >
              <svg width="20" height="20" viewBox="0 0 28 28" aria-hidden="true">
                <path fill="currentColor" d="M16.646 7.646 10.293 14l6.353 6.354.708-.708L11.707 14l5.646-5.646z" />
              </svg>
            </button>
            <span class="yc-mp ot-value">{calendarTitle(props.pick.viewY, props.pick.viewM + 1)}</span>
            <button
              type="button"
              class="yc-nav"
              aria-label={translate("Next month")}
              disabled={!nextMonthOk()}
              onClick={() => {
                const m = props.pick.viewM + 1;
                props.onPick({ ...props.pick, viewM: m > 11 ? 0 : m, viewY: m > 11 ? props.pick.viewY + 1 : props.pick.viewY });
              }}
            >
              <svg width="20" height="20" viewBox="0 0 28 28" aria-hidden="true">
                <path fill="currentColor" d="M11.354 7.646 17.707 14l-6.353 6.354.707.707L19.121 14 12.06 6.94z" />
              </svg>
            </button>
          </div>
          <div class="yc-wd">
            <For each={calendarWeekdays(WEEKDAYS)}>{(w) => <span>{w}</span>}</For>
          </div>
          <div class="yc-cal">
            <For each={cells()}>
              {(iso) => (
                <Show when={iso} fallback={<span />}>
                  <button
                    type="button"
                    class={"yc-dy" + (iso === props.pick.day ? " on" : "") + (iso === today ? " td" : "")}
                    disabled={(iso ?? "") > today}
                    onClick={() => props.onPick({ ...props.pick, day: iso! })}
                  >
                    {Number(iso!.slice(8))}
                  </button>
                </Show>
              )}
            </For>
          </div>
          <Show when={!props.hasHistory(props.pick.day)}>
            <div class="yc-hint">{translate("No stored yields for this date. Edit the values in the table.")}</div>
          </Show>
          <button type="button" class="yc-go" onClick={props.onApply}>
            {props.pick.day === today ? translate("Select Current") : translateWith("Select {0}", dayLabel(props.pick.day))}
          </button>
        </Show>
      </div>
    </Portal>
  );
}

/* ── Country picker ──────────────────────────────────────────────────────── */

function CountryPicker(props: {
  query: string;
  onQuery: (q: string) => void;
  onPick: (code: string) => void;
  onClose: () => void;
}) {
  let input!: HTMLInputElement;
  onMount(() => input?.focus());
  const groups = createMemo(() => {
    const q = props.query.trim().toLowerCase();
    return countryRegions()
      .map((g) => ({ region: g.region, countries: g.countries.filter((c) => !q || c.name.toLowerCase().includes(q)) }))
      .filter((g) => g.countries.length > 0);
  });
  return (
    <Portal>
      <div class="yc-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
        <div class="yc-modal yc-country-modal" role="dialog" aria-modal="true" aria-label={translate("Select country")}>
          <div class="yc-modal-head">
            <h3>{translate("Select country")}</h3>
            <button type="button" class="yc-x" aria-label={translate("Close")} onClick={props.onClose}>
              <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
                <path fill="currentColor" d="M14 13.3l6.15-6.15.7.7L14.7 14l6.15 6.15-.7.7L14 14.7l-6.15 6.15-.7-.7L13.3 14 7.15 7.85l.7-.7L14 13.3z" />
              </svg>
            </button>
          </div>
          <div class="yc-search">
            <YieldIcon name="search" />
            <input
              ref={input}
              value={props.query}
              placeholder={translate("Search")}
              aria-label={translate("Search")}
              autocomplete="off"
              onInput={(e) => props.onQuery(e.currentTarget.value)}
            />
          </div>
          <div class="yc-country-list">
            <Show when={groups().length > 0} fallback={<div class="yc-empty">{translate("No countries found")}</div>}>
              <For each={groups()}>
                {(g) => (
                  <>
                    <div class="yc-region" data-no-translate>{g.region}</div>
                    <div class="yc-country-cols">
                      <For each={g.countries}>
                        {(c) => (
                          <button type="button" class="yc-country-item" onClick={() => props.onPick(c.code)}>
                            <CountryFlag code={c.code} class="yc-flag" />
                            <span data-no-translate>{c.name}</span>
                          </button>
                        )}
                      </For>
                    </div>
                  </>
                )}
              </For>
            </Show>
          </div>
        </div>
      </div>
    </Portal>
  );
}

function RemoveDialog(props: { onCancel: () => void; onRemove: () => void }) {
  return (
    <Portal>
      <div class="yc-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()}>
        <div class="yc-modal" role="dialog" aria-modal="true" aria-label={translate("Remove this yield curve?")}>
          <button type="button" class="yc-x" aria-label={translate("Close")} onClick={props.onCancel}>
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
              <path fill="currentColor" d="M14 13.3l6.15-6.15.7.7L14.7 14l6.15 6.15-.7.7L14 14.7l-6.15 6.15-.7-.7L13.3 14 7.15 7.85l.7-.7L14 13.3z" />
            </svg>
          </button>
          <h3>{translate("Remove this yield curve?")}</h3>
          <p>{translate("Doing this will remove it from both the chart and the table, but you can always add it again later.")}</p>
          <div class="yc-modal-buttons">
            <button type="button" class="yc-btn" onClick={props.onCancel}>
              {translate("Cancel")}
            </button>
            <button type="button" class="yc-btn yc-danger" onClick={props.onRemove}>
              {translate("Remove")}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

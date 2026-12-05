/*
 * Macro Maps: the world map of an economic indicator over time, in the
 * Screener's right split view (or its overlay and full screen). The panel
 * shell (resizer, split/overlay, collapse, full screen, close) is the
 * Screener's; the map, timeline and country list are the reference design.
 *
 * The data comes from src/data/macro-maps: mock.ts is the demo source and the
 * only file to replace with real data (or use setData()).
 */
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import {
  geoEqualEarth,
  geoEquirectangular,
  geoNaturalEarth1,
  geoPath,
  select,
  zoom,
  zoomIdentity,
  type GeoPermissibleObjects,
  type GeoProjection,
  type ZoomBehavior,
  type ZoomTransform,
} from "d3";
import { feature } from "topojson-client";
import type { Feature, FeatureCollection } from "geojson";
import { Icon } from "../../components/Icon";
import { saveFile } from "../../data/save-file";
import { dataRevision, isMockData, loadIndicator, seriesOf, valueAt } from "../../data/macro-maps/data";
import { monthLabel, N, ymOf } from "../../data/macro-maps/format";
import { CAT, IND, INDICATOR_BY_ID, type MacroIndicator } from "../../data/macro-maps/indicators";
import { resetFavorites, settings, updateSettings } from "../../data/macro-maps/settings";
import type { NormalizedSeries } from "../../data/macro-maps/types";
import { countryMeta, FLAG, GROUPS, N2A, TOPO } from "../../data/macro-maps/world";
import {
  MACRO_MAPS_MIN_WIDTH,
  MACRO_MAPS_OVERLAY_MIN_WIDTH,
  macroMapsPanel,
} from "../../data/macro-maps-store";
import { numberText } from "../../i18n/format";
import { translateWith } from "../../i18n/translator";
import { ExtrasList, type ExtrasRow } from "./ExtrasList";
import { IndicatorDialog } from "./IndicatorDialog";
import { CountryFlag } from "./parts";

const FEATURES = (feature(TOPO, TOPO.objects.countries) as unknown as FeatureCollection).features.filter(
  (f) => f.properties?.name !== "Antarctica",
);
const SHORT: Record<string, string> = { "840": "USA", "784": "UAE" };
const TICKS = [0, 1, 2, 3, 4];

/** The values of `ind` at month `at`, binned for the legend when it has no fixed stops. */
function autoBins(ind: MacroIndicator, at: number): number[] {
  const series = seriesOf(ind.id);
  const values: number[] = [];
  if (series) for (const id of Object.keys(series)) {
    const v = series[id][at];
    if (v != null) values.push(v);
  }
  values.sort((a, b) => a - b);
  if (values.length < 6) return [0, 1, 2, 3, 4];
  const out = [1, 2, 3, 4, 5].map((k) => +values[Math.floor((k * values.length) / 6)].toPrecision(2));
  return out.filter((x, i) => !i || x > out[i - 1]);
}

/** The country/indicator card of the map tooltip and the info box. */
function InfoBody(props: { id: string; ind: MacroIndicator; at: number; series: NormalizedSeries | undefined }) {
  const meta = () => countryMeta(props.id);
  const cur = () => valueAt(props.series, props.id, props.at);
  const prev = () => (props.at > 0 ? valueAt(props.series, props.id, props.at - 1) : null);
  const changed = () => {
    const v = cur();
    const p = prev();
    return v != null && p != null && v !== p ? props.ind.format(Math.abs(v - p)) : null;
  };
  return (
    <div class="ic">
      <b>
        <CountryFlag code={FLAG[props.id]} />
        <span data-no-translate>{meta().n}</span>
      </b>
      <div>
        <span data-no-translate>{props.ind.name}</span>:{" "}
        <b class="ot-value">{cur() == null ? "No data" : props.ind.format(cur()!)}</b>
        <Show when={changed()}>
          {(delta) => (
            <span class="ot-value">
              {" "}
              {cur()! > prev()! ? "▲ " : "▼ "}
              {delta()}
            </span>
          )}
        </Show>
      </div>
      <div>
        <span class="ot-value">{monthLabel(props.at)}</span>
        <Show when={meta().c}>
          {(city) => (
            <span>
              {" · "}
              <span data-no-translate>{city()}</span>
            </span>
          )}
        </Show>
        <Show when={meta().p}>
          {(pop) => (
            <span>
              {" · "}
              {translateWith("Population {0}", numberText(pop()!, { notation: "compact", maximumFractionDigits: 1 }))}
            </span>
          )}
        </Show>
      </div>
    </div>
  );
}

export function MacroMapsPanel() {
  let mmRoot!: HTMLDivElement;
  let mapEl!: HTMLDivElement;
  let svgEl!: SVGSVGElement;
  let zoomer: ZoomBehavior<SVGSVGElement, unknown> | null = null;

  const [indicator, setIndicator] = createSignal<MacroIndicator>(IND[0]);
  const [t, setT] = createSignal(N - 1);
  const [hoveredId, setHoveredId] = createSignal<string | null>(null);
  const [tip, setTip] = createSignal<{ x: number; y: number } | null>(null);
  const [selected, setSelected] = createSignal<string | null>(null);
  const [extrasGroup, setExtrasGroup] = createSignal("G20");
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [dialogOpen, setDialogOpen] = createSignal(false);
  const [panelWidth, setPanelWidth] = createSignal(Number.POSITIVE_INFINITY);
  const [transform, setTransform] = createSignal<ZoomTransform>(zoomIdentity);

  const hover = createMemo(() => {
    const id = hoveredId();
    const pos = tip();
    return id && pos ? { id, x: pos.x, y: pos.y } : null;
  });
  /** The hovered or selected country is drawn last, so its wider border stays above its neighbours. */
  const orderedFeatures = createMemo(() => {
    const raised = hoveredId() ?? selected();
    if (!raised) return FEATURES;
    const feature = FEATURES.find((f) => String(f.id) === raised);
    return feature ? [...FEATURES.filter((f) => f !== feature), feature] : FEATURES;
  });

  const overlay = () => macroMapsPanel.mode() === "overlay";
  const compact = () => panelWidth() < 760;

  const projection = createMemo<GeoProjection>(() => {
    const maker = settings().projection === "equal" ? geoEqualEarth : settings().projection === "flat" ? geoEquirectangular : geoNaturalEarth1;
    return maker().fitSize([960, 500], { type: "Sphere" } as GeoPermissibleObjects);
  });
  const geoPathOf = createMemo(() => geoPath(projection()));
  const pathOf = (f: Feature): string | undefined => geoPathOf()(f as GeoPermissibleObjects) ?? undefined;

  const series = createMemo(() => {
    dataRevision();
    return seriesOf(indicator().id);
  });
  const bins = createMemo(() => {
    dataRevision();
    t();
    const ind = indicator();
    return ind.bins ?? autoBins(ind, t());
  });
  const colorOf = (v: number): string => {
    const ind = indicator();
    return ind.colors[bins().filter((x) => v >= x).length] ?? ind.colors[ind.colors.length - 1];
  };
  const legendColors = () => indicator().colors.slice(0, bins().length + 1);
  const valueOf = (id: string, at = t()) => valueAt(series(), id, at);

  const tabs = createMemo(() => {
    const current = indicator().id;
    const favorites = settings().favorites;
    const ids = favorites.includes(current) ? favorites : [...favorites, current];
    return ids.map((id) => INDICATOR_BY_ID.get(id)).filter((x): x is MacroIndicator => !!x);
  });

  const extrasRows = createMemo<ExtrasRow[]>(() => {
    dataRevision();
    t();
    const seriesNow = series();
    const group = GROUPS.find((g) => g[0] === extrasGroup()) ?? GROUPS[0];
    const rows: ExtrasRow[] = [];
    for (const id of group[1]) {
      const value = valueAt(seriesNow, id, t());
      if (value == null) continue;
      const meta = countryMeta(id);
      rows.push({ id, name: SHORT[id] ?? meta.n, iso: N2A[id] ?? id, value, color: colorOf(value), flag: FLAG[id] });
    }
    rows.sort((a, b) => b.value - a.value);
    return rows;
  });

  async function chooseIndicator(id: string): Promise<void> {
    const next = INDICATOR_BY_ID.get(id);
    if (!next) return;
    setIndicator(next);
    setSelected(null);
    await loadIndicator(next);
  }

  function updateHover(e: PointerEvent, id: string): void {
    const rect = mapEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (hoveredId() !== id) setHoveredId(id);
    setTip({ x: Math.max(6, Math.min(x + 16, rect.width - 250)), y: Math.max(y - 80, 6) });
  }

  function clearHover(): void {
    setHoveredId(null);
    setTip(null);
  }

  function pick(id: string, zoomToCountry: boolean): void {
    if (selected() === id && !zoomToCountry) {
      setSelected(null);
      return;
    }
    setSelected(id);
    if (zoomToCountry) zoomTo(id);
  }

  function zoomTo(id: string): void {
    if (!zoomer) return;
    const f = FEATURES.find((x) => String(x.id) === id);
    if (!f) return;
    const [[x0, y0], [x1, y1]] = geoPathOf().bounds(f as GeoPermissibleObjects);
    const k = Math.max(1, Math.min(8, 0.7 / Math.max((x1 - x0) / 960, (y1 - y0) / 500)));
    const tr = zoomIdentity.translate(480 - (k * (x0 + x1)) / 2, 250 - (k * (y0 + y1)) / 2).scale(k);
    void select(svgEl).transition().duration(600).call(zoomer.transform, tr);
  }

  function zoomBy(factor: number): void {
    if (zoomer) void select(svgEl).transition().call(zoomer.scaleBy, factor);
  }

  function zoomReset(): void {
    if (zoomer) void select(svgEl).transition().duration(450).call(zoomer.transform, zoomIdentity);
  }

  const overlayWidth = () =>
    macroMapsPanel.overlayWidth() ?? Math.max(MACRO_MAPS_OVERLAY_MIN_WIDTH, Math.round(document.documentElement.clientWidth / 2));

  function beginResize(e: MouseEvent): void {
    e.preventDefault();
    const startX = e.clientX;
    const over = overlay();
    const startW = over ? overlayWidth() : macroMapsPanel.width();
    const set = (px: number, commit = false) => (over ? macroMapsPanel.setOverlayWidth(px, commit) : macroMapsPanel.setWidth(px, commit));
    const maxW = () =>
      Math.max(over ? MACRO_MAPS_OVERLAY_MIN_WIDTH : MACRO_MAPS_MIN_WIDTH, document.documentElement.clientWidth - (over ? 100 : 360));
    const onMove = (ev: MouseEvent) => set(Math.min(maxW(), startW + (startX - ev.clientX)));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      set(over ? overlayWidth() : macroMapsPanel.width(), true);
    };
    document.body.style.cursor = "ew-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  async function savePng(): Promise<void> {
    if (!svgEl) return;
    const style = getComputedStyle(mmRoot);
    const bg = style.getPropertyValue("--mm-bg").trim() || "#fff";
    const fg = style.getPropertyValue("--mm-fg").trim() || "#000";
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.querySelectorAll("path").forEach((el) => {
      el.setAttribute("stroke", bg);
      el.setAttribute("stroke-width", ".4");
      el.removeAttribute("class");
    });
    clone.setAttribute("width", "1920");
    clone.setAttribute("height", "1000");
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("map image"));
        img.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 1920;
      canvas.height = 1120;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1920, 1120);
      ctx.drawImage(img, 0, 70, 1920, 1000);
      ctx.fillStyle = fg;
      ctx.font = '600 30px "Trebuchet MS",sans-serif';
      ctx.fillText(translateWith("Macro Maps · {0} · {1}", indicator().name, monthLabel(t())), 30, 50);
      ctx.font = '16px "Trebuchet MS",sans-serif';
      legendColors().forEach((color, i) => {
        ctx.fillStyle = color;
        ctx.fillRect(660 + i * 100, 1090, 100, 10);
        if (i) {
          ctx.fillStyle = fg;
          ctx.fillText(indicator().format(bins()[i - 1]), 650 + i * 100, 1080);
        }
      });
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (png) await saveFile(`macro-map-${indicator().id}-${ymOf(t())}.png`, png, "image/png");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  onMount(() => {
    zoomer = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 12])
      .translateExtent([
        [0, 0],
        [960, 500],
      ])
      .on("zoom", (e) => setTransform(e.transform));
    select(svgEl).call(zoomer);
    const ro = new ResizeObserver(() => setPanelWidth(mmRoot.clientWidth));
    ro.observe(mmRoot);
    const onDocClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest("#setw")) setSettingsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (dialogOpen()) {
        e.preventDefault();
        setDialogOpen(false);
        return;
      }
      if (macroMapsPanel.fullscreen()) {
        e.preventDefault();
        macroMapsPanel.setFullscreen(false);
        return;
      }
      if (overlay()) {
        e.preventDefault();
        macroMapsPanel.setOpen(false);
      }
    };
    document.addEventListener("click", onDocClick);
    window.addEventListener("keydown", onKey);
    void chooseIndicator("inflation");
    onCleanup(() => {
      select(svgEl).on(".zoom", null);
      ro.disconnect();
      document.removeEventListener("click", onDocClick);
      window.removeEventListener("keydown", onKey);
    });
  });

  return (
    <div
      class="scr-split"
      classList={{ "is-fullscreen": macroMapsPanel.fullscreen(), "is-overlay": overlay() }}
      style={
        overlay()
          ? { width: `${overlayWidth()}px` }
          : macroMapsPanel.fullscreen()
            ? undefined
            : { width: `${macroMapsPanel.width()}px` }
      }
    >
      <Show when={!macroMapsPanel.fullscreen()}>
        <div class="scr-resizer" role="separator" aria-orientation="vertical" onMouseDown={beginResize} />
      </Show>
      <section class="scr-panel" aria-label="Macro Maps">
        <header class="scr-panel-header">
          <div class="scr-panel-title-block">
            <Show when={!macroMapsPanel.fullscreen()}>
              <button
                type="button"
                class="scr-light-btn scr-light-btn--ghost is-icon-only"
                title={overlay() ? "Move overlay to split-view" : "Move split-view to overlay"}
                aria-label={overlay() ? "Move overlay to split-view" : "Move split-view to overlay"}
                onClick={() => macroMapsPanel.setMode(overlay() ? "split" : "overlay")}
              >
                <Icon name={overlay() ? "scr-overlay-to-split" : "scr-split-to-overlay"} size={28} />
              </button>
            </Show>
            <div class="scr-panel-title">Macro Maps</div>
          </div>
          <div class="scr-panel-buttons">
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              title="Collapse panel"
              aria-label="Collapse panel"
              onClick={() => macroMapsPanel.collapse()}
            >
              <Icon name="st-footer-collapse-panel" size={28} />
            </button>
            <Show when={!overlay()}>
              <button
                type="button"
                class="scr-light-btn scr-light-btn--ghost is-icon-only"
                title={macroMapsPanel.fullscreen() ? "Restore panel" : "Fullscreen mode"}
                aria-label={macroMapsPanel.fullscreen() ? "Restore panel" : "Fullscreen mode"}
                onClick={() => macroMapsPanel.setFullscreen(!macroMapsPanel.fullscreen())}
              >
                <Icon name={macroMapsPanel.fullscreen() ? "scr-panel-restore" : "scr-panel-fullscreen"} size={28} />
              </button>
            </Show>
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              data-i18n-sense="action"
              title="Close"
              aria-label="Close"
              onClick={() => macroMapsPanel.setOpen(false)}
            >
              <Icon name="scr-panel-close" size={28} />
            </button>
          </div>
        </header>

        <div class="scr-body mm-app" classList={{ "is-compact": compact() }} ref={mmRoot}>
          <div id="bar">
            <div id="sw">
              <button id="sb" class="ib" type="button" title="Search indicators" aria-label="Search indicators" onClick={() => setDialogOpen(true)}>
                <Icon name="scr-search" size={28} />
              </button>
            </div>
            <div id="tabs">
              <For each={tabs()}>
                {(item) => (
                  <button
                    type="button"
                    class={"pill" + (item.id === indicator().id ? " on" : "")}
                    data-no-translate
                    onClick={() => void chooseIndicator(item.id)}
                  >
                    {item.name}
                  </button>
                )}
              </For>
            </div>
            <div class="mm-meta">
              <Show when={isMockData()}>
                <span id="badge">MOCK DATA</span>
              </Show>
              <span id="dt" class="ot-value">{monthLabel(t())}</span>
              <div id="setw">
                <button
                  id="stb"
                  class="ib"
                  type="button"
                  title="Settings"
                  aria-label="Settings"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSettingsOpen(!settingsOpen());
                  }}
                >
                  <Icon name="scr-settings" size={28} />
                </button>
                <Show when={settingsOpen()}>
                  <div id="menu" class="card">
                    <div class="mr">
                      <div class="ml">Map projection</div>
                      <div class="seg">
                        <For each={[
                          { id: "natural" as const, label: "Natural" },
                          { id: "equal" as const, label: "Equal Earth" },
                          { id: "flat" as const, label: "Flat" },
                        ]}>
                          {(p) => (
                            <button
                              type="button"
                              class={settings().projection === p.id ? "on" : undefined}
                              onClick={() => updateSettings({ projection: p.id })}
                            >
                              {p.label}
                            </button>
                          )}
                        </For>
                      </div>
                    </div>
                    <label class="sw">
                      <span>Map extras</span>
                      <input type="checkbox" checked={settings().extras} onChange={(e) => updateSettings({ extras: e.currentTarget.checked })} />
                    </label>
                    <label class="sw">
                      <span>Country borders</span>
                      <input type="checkbox" checked={settings().borders} onChange={(e) => updateSettings({ borders: e.currentTarget.checked })} />
                    </label>
                    <label class="sw">
                      <span>Legend</span>
                      <input type="checkbox" checked={settings().legend} onChange={(e) => updateSettings({ legend: e.currentTarget.checked })} />
                    </label>
                    <button id="reset" type="button" onClick={resetFavorites}>
                      Reset favorite tabs
                    </button>
                  </div>
                </Show>
              </div>
              <button id="cam" class="ib" type="button" title="Save PNG" aria-label="Save PNG" onClick={() => void savePng()}>
                <Icon name="header-take-a-snapshot" size={28} />
              </button>
            </div>
          </div>

          <div id="main">
            <div id="left">
              <div
                id="map"
                ref={mapEl}
                classList={{ nb: !settings().borders }}
                style={`--hl: ${indicator().colors[indicator().colors.length - 1]}`}
              >
                <svg ref={svgEl} viewBox="0 0 960 500" preserveAspectRatio="xMidYMid meet">
                  <g transform={`translate(${transform().x},${transform().y}) scale(${transform().k})`}>
                    <For each={orderedFeatures()}>
                      {(f) => {
                        const id = String(f.id);
                        const value = () => valueOf(id);
                        return (
                          <path
                            d={pathOf(f)}
                            style={{ fill: value() == null ? "var(--mm-nod)" : colorOf(value()!) }}
                            classList={{ hl: hoveredId() === id, sel: selected() === id }}
                            onPointerEnter={(e) => updateHover(e, id)}
                            onPointerMove={(e) => updateHover(e, id)}
                            onPointerLeave={clearHover}
                            onClick={() => pick(id, false)}
                          />
                        );
                      }}
                    </For>
                  </g>
                </svg>
                <Show when={hover()}>
                  {(hover) => (
                    <div id="tip" class="card" style={{ left: `${hover().x}px`, top: `${hover().y}px`, opacity: 1 }}>
                      <InfoBody id={hover().id} ind={indicator()} at={t()} series={series()} />
                    </div>
                  )}
                </Show>
                <Show when={selected()}>
                  {(id) => (
                    <div id="info" class="card">
                      <button id="ix" type="button" aria-label="Close" title="Close" onClick={() => setSelected(null)}>
                        ×
                      </button>
                      <InfoBody id={id()} ind={indicator()} at={t()} series={series()} />
                    </div>
                  )}
                </Show>
                <div id="zoom">
                  <div id="zg">
                    <button id="zi" type="button" aria-label="Zoom in" title="Zoom in" disabled={transform().k >= 11.99} onClick={() => zoomBy(1.6)}>
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" fill="none" aria-hidden="true">
                        <path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M13.9 14.1V22h1.2v-7.9H23v-1.2h-7.9V5h-1.2v7.9H6v1.2h7.9z" />
                      </svg>
                    </button>
                    <button id="zo" type="button" aria-label="Zoom out" title="Zoom out" disabled={transform().k <= 1.001} onClick={() => zoomBy(1 / 1.6)}>
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" fill="none" aria-hidden="true">
                        <path fill="currentColor" d="M23 14.1H6v-1.2h17v1.2z" />
                      </svg>
                    </button>
                  </div>
                  <Show when={transform().k > 1.001}>
                    <button id="zr" type="button" aria-label="Reset zoom" title="Reset zoom" onClick={zoomReset}>
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" fill="none" aria-hidden="true">
                        <path fill="currentColor" d="M21 16.98h-3.33l4.682 4.665-.706.71-4.665-4.65V21H16v-5h5zM11.981 21H11v-3.31l-4.645 4.662-.71-.704 4.65-4.668H6.982V16h5zm10.37-14.646-4.68 4.667h3.328V12h-5V7h.982v3.295l4.665-4.65zM11 10.293V6.979h.982v5h-5V11h3.311L5.646 6.354l.707-.708z" />
                      </svg>
                    </button>
                  </Show>
                </div>
              </div>
              <Show when={settings().legend}>
                <div id="leg">
                  <div id="lg">
                    <For each={legendColors()}>
                      {(color, i) => (
                        <i style={{ background: color }}>
                          <Show when={i() > 0}>
                            <em class="ot-value">{indicator().format(bins()[i() - 1])}</em>
                          </Show>
                        </i>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
              <div id="tk">
                <For each={TICKS}>{(k) => <span class="ot-value">{monthLabel(Math.round((k * (N - 1)) / 4))}</span>}</For>
              </div>
              <input id="sl" type="range" min="0" max={N - 1} value={t()} onInput={(e) => setT(+e.currentTarget.value)} />
            </div>
            <Show when={settings().extras}>
              <ExtrasList
                groups={GROUPS}
                group={extrasGroup()}
                rows={extrasRows()}
                selected={selected()}
                month={monthLabel(t())}
                format={indicator().format}
                onGroup={setExtrasGroup}
                onPick={(id) => pick(id, true)}
              />
            </Show>
          </div>

          <Show when={dialogOpen()}>
            <IndicatorDialog
              initialCategory={indicator().cat || CAT[0]?.name || "GDP"}
              currentId={indicator().id}
              onPick={(id) => {
                setDialogOpen(false);
                void chooseIndicator(id);
              }}
              onClose={() => setDialogOpen(false)}
            />
          </Show>
        </div>
      </section>
    </div>
  );
}

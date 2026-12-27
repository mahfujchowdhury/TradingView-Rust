/*
 * ChartContextMenu — the menu that opens on right-clicking the chart pane.
 * Ported to SolidJS from the reference mock. Renders in the
 * chart page DOM (not a separate window): 32px rows, 36px icon cell, 14px text,
 * bg #1f1f1f, 6px radius. Items/order/separators/shortcuts/icons are static;
 * dynamic pieces are filled by buildChartContextMenu in ChartView.
 *
 * Purely presentational: ChartView owns open/close + supplies the node list.
 */
import { createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { createPopover } from "../../components/popover";
import { fitMenuRef } from "../../components/menu-fit";
import { endEdge, inlineSign } from "../../components/reading-direction";
import { contextMenuShown } from "./menu-escape";

// ── Menu model ──
export type CtxNode =
  | { kind: "separator" }
  | {
      kind: "item";
      id: string;
      label: string;
      shortcut?: string;
      icon?: JSX.Element;
      /** A function keeps the check live while the menu stays open. */
      checked?: boolean | (() => boolean);
      disabled?: boolean;
      submenu?: CtxNode[];
      onSelect?: () => void;
      /** The menu stays open after the row acts. */
      keepOpen?: boolean;
      /** A trash button on hover that removes the row's object (saved
       *  chart templates); the menu closes. */
      onRemove?: () => void;
    };

// ── Icons of the context menu's iconCell ──
export const CtxIcons = {
  reset: (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <g fill="none" fill-rule="evenodd" stroke="currentColor">
        <path d="M6.5 15A8.5 8.5 0 1 0 15 6.5H8.5" />
        <path d="M12 10L8.5 6.5 12 3" />
      </g>
    </svg>
  ),
  alert: (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <path fill="currentColor" d="m19.54 4.5 3.96 4.32-.74.68-3.96-4.32.74-.68ZM7.46 4.5 3.5 8.82l.74.68L8.2 5.18l-.74-.68ZM19.74 10.33A7.5 7.5 0 0 1 21 14.5v.5h1v-.5a8.5 8.5 0 1 0-8.5 8.5h.5v-1h-.5a7.5 7.5 0 1 1 6.24-11.67Z" />
      <path fill="currentColor" d="M13 9v5h-3v1h4V9h-1ZM19 20v-4h1v4h4v1h-4v4h-1v-4h-4v-1h4Z" />
    </svg>
  ),
  buy: (
    <svg viewBox="0 0 28 28" width="18" height="18" fill="none">
      <path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M19.9792 16.6205C19.7396 16.8955 19.3241 16.9285 19.044 16.6948L14.3924 12.8117L14.072 12.5442L13.7516 12.8117L9.10009 16.6947C8.82008 16.9285 8.40456 16.8955 8.16495 16.6205C7.92467 16.3447 7.94981 15.9272 8.22144 15.6822L14.0721 10.4057L19.9227 15.6822C20.1943 15.9272 20.2195 16.3447 19.9792 16.6205ZM18.4032 17.4624C19.1009 18.0448 20.1362 17.9626 20.7332 17.2774C21.3318 16.5902 21.2692 15.55 20.5924 14.9396L14.407 9.36109L14.0721 9.05908L13.7373 9.36109L7.55171 14.9396C6.87492 15.55 6.81229 16.5902 7.41096 17.2774C8.00796 17.9626 9.04326 18.0448 9.74094 17.4624L14.072 13.8468L18.4032 17.4624Z" />
    </svg>
  ),
  sell: (
    <svg viewBox="0 0 28 28" width="18" height="18" fill="none">
      <path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M19.9792 12.2892C19.7396 12.0142 19.3241 11.9812 19.044 12.2149L14.3924 16.098L14.072 16.3655L13.7516 16.098L9.10009 12.2149C8.82008 11.9812 8.40456 12.0142 8.16495 12.2892C7.92467 12.565 7.94981 12.9825 8.22144 13.2275L14.0721 18.504L19.9227 13.2275C20.1943 12.9825 20.2195 12.565 19.9792 12.2892ZM18.4032 11.4472C19.1009 10.8648 20.1362 10.9471 20.7332 11.6323C21.3318 12.3195 21.2692 13.3597 20.5924 13.9701L14.407 19.5486L14.0721 19.8506L13.7373 19.5486L7.55171 13.9701C6.87492 13.3597 6.81229 12.3195 7.41096 11.6323C8.00796 10.9471 9.04326 10.8648 9.74094 11.4473L14.072 15.0628L18.4032 11.4472Z" />
    </svg>
  ),
  order: (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <path fill="currentColor" d="M22 6H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h10v1H6a2 2 0 0 1-2-2V7c0-1.1.9-2 2-2h16a2 2 0 0 1 2 2v8h-1V7a1 1 0 0 0-1-1m-6 6.77-3.41-2.48-.6.81 4 2.9 4-2.9-.58-.8zm-4 2.47L8.59 17.7l-.6-.8L12 14 16 16.9l-.59.81zM21 17v3h-3v1h3v3h1v-3h3v-1h-3v-3z" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.0" stroke-linecap="round" stroke-linejoin="round">
      <path d="M7.5 4h9L21 12l-4.5 8h-9L3 12z" />
      <circle cx="12" cy="12" r="3.5" />
    </svg>
  ),
  hide: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.0" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM4 20L20 4" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  show: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.0" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  addIndicator: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 10l4-4 4 3 4-4" />
      <path d="M4 20v-2M8 20v-6M12 20v-4M16 20v-3" />
      <path d="M19 10v6M16 13h6" />
    </svg>
  ),
  metric: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="14" width="4.5" height="6" rx="0.5" />
      <rect x="7.5" y="8" width="4.5" height="12" rx="0.5" />
      <rect x="12" y="11" width="4.5" height="9" rx="0.5" />
      <rect x="16.5" y="5" width="4.5" height="15" rx="0.5" />
    </svg>
  ),
  metrics: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
    </svg>
  ),
  layers: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="12 3 21 8.5 12 14 3 8.5 12 3" />
      <polyline points="3 13.5 12 19 21 13.5" />
    </svg>
  ),
  move: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="12 4 19 10 5 10 12 4" />
      <polygon points="12 20 19 14 5 14 12 20" />
    </svg>
  ),
  pin: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="6" cy="18" r="1.5" />
      <path d="M6 16.5V4M3 7l3-3 3 3" />
      <path d="M7.5 18H20M17 15l3 3-3 3" />
    </svg>
  ),
  watchlist: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 11V3H5v18h7M8 8h8M8 12h6M18 14v8M14 18h8" />
    </svg>
  ),
  note: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 12v9H4V4h9M9 15l1-4 8-8 3 3-8 8z" />
    </svg>
  ),
  info: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </svg>
  ),
  favorite: (
    <svg viewBox="0 0 28 28" width="18" height="18" fill="none">
      <path fill="currentColor" fill-rule="evenodd" d="m17.13 9.74 7.37.9-5.44 5.06L20.4 23 14 19.38 7.6 23l1.34-7.3-5.44-5.06 7.37-.9L14 3l3.13 6.74Zm5.11 1.63-4.26 3.97 1.04 5.74L14 18.24l-5.02 2.84 1.04-5.74-4.26-3.97 5.79-.7L14 5.37l2.45 5.3 5.8.7Z" />
    </svg>
  ),
  remove: (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <path fill="currentColor" d="M18 7h5v1h-2.01l-1.33 14.64a1.5 1.5 0 0 1-1.5 1.36H9.84a1.5 1.5 0 0 1-1.49-1.36L7.01 8H5V7h5V6c0-1.1.9-2 2-2h4a2 2 0 0 1 2 2v1Zm-6-2a1 1 0 0 0-1 1v1h6V6a1 1 0 0 0-1-1h-4ZM8.02 8l1.32 14.54a.5.5 0 0 0 .5.46h8.33a.5.5 0 0 0 .5-.46L19.99 8H8.02Z" />
    </svg>
  ),
  // Alert label menu: pause (two bars in a circle), restart (a play sign in a
  // circle), edit (a hexagon with a dot ring).
  pause: (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <g fill="none" stroke="currentColor">
        <circle cx="14" cy="14" r="9.5" />
        <path d="M11.5 10v8M16.5 10v8" />
      </g>
    </svg>
  ),
  restart: (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <g fill="none" stroke="currentColor" stroke-linejoin="round">
        <circle cx="14" cy="14" r="9.5" />
        <path d="M12 10v8l6-4-6-4Z" />
      </g>
    </svg>
  ),
  edit: (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <g fill="none" stroke="currentColor" stroke-linejoin="round">
        <path d="M9.25 5.5h9.5L23.5 14l-4.75 8.5h-9.5L4.5 14l4.75-8.5Z" />
        <circle cx="14" cy="14" r="3.5" />
      </g>
    </svg>
  ),
  // A leading checkmark for a toggled-on item (swaps the iconCell glyph).
  check: (
    <svg viewBox="0 0 28 28" width="18" height="18">
      <path fill="currentColor" d="m11.18 18.3-4.6-4.6.71-.7 3.89 3.89 9.13-9.13.7.7-9.83 9.84Z" />
    </svg>
  ),
};

// Fresh checkmark per row — `CtxIcons.check` is a single DOM node (Solid JSX
// evaluates once at module init), so reusing it across several checked rows
// would leave it only in the LAST row that mounted it.
const CheckGlyph = () => (
  <svg viewBox="0 0 28 28" width="18" height="18">
    <path fill="currentColor" d="m11.18 18.3-4.6-4.6.71-.7 3.89 3.89 9.13-9.13.7.7-9.83 9.84Z" />
  </svg>
);

// The submenu chevron (a 10×16 glyph in the trailing cell).
const SubmenuArrow = () => (
  <svg viewBox="0 0 10 16" width="6" height="10" class="ot-chart-ctx-arrow ot-flip-rtl" aria-hidden="true">
    <path fill="currentColor" d="M.6 1.4l1.4-1.4 8 8-8 8-1.4-1.4 6.389-6.532-6.389-6.668z" />
  </svg>
);

type Props = {
  x: number;
  y: number;
  /** (x, y) is the menu's end / bottom edge (a menu opened above its anchor); see fitToWindow. */
  endX?: boolean;
  endY?: boolean;
  nodes: CtxNode[];
  onClose: () => void;
};


export function ChartContextMenu(props: Props) {
  const [openSub, setOpenSub] = createSignal<string | null>(null);
  const [subPos, setSubPos] = createSignal<{ left: number; top: number }>({ left: 0, top: 0 });

  // While shown, an Escape closes the menu only (menu-escape.ts).
  onMount(() => onCleanup(contextMenuShown()));
  // "Outside" must include the SUBMENU, which renders as a sibling of the
  // root div — a plain ref.contains() check closed the menu on the capture
  // mousedown of any submenu click, before the item's onClick could fire.
  // Escape closes it in the bubble phase, after the chart has asked menu-escape.ts.
  createPopover(undefined, {
    onClose: props.onClose,
    placement: false,
    press: "mousedown",
    insideSelector: ".ot-chart-ctx-menu",
    on: { target: "window", capture: true },
    keys: { target: "window", capture: false },
    escape: "pass",
  });

  const select = (n: Extract<CtxNode, { kind: "item" }>) => {
    if (n.disabled) return;
    if (n.submenu) return; // submenu parents don't act on click
    n.onSelect?.();
    if (!n.keepOpen) props.onClose();
  };

  const renderItems = (list: CtxNode[], isSub: boolean) =>
    list.map((n, i) => {
      if (n.kind === "separator") return <div class="ot-chart-ctx-separator" role="separator" data-sep={i} />;
      const checked = () => (typeof n.checked === "function" ? n.checked() : n.checked);
      // The CtxIcons are single DOM nodes: a copy per row, so rows sharing an
      // icon (one alert row per source) each show it.
      const leading = () => (checked() ? <CheckGlyph /> : n.icon instanceof Node ? n.icon.cloneNode(true) : n.icon);
      return (
        <div
          class={`ot-chart-ctx-item${n.disabled ? " is-disabled" : ""}${openSub() === n.id ? " is-active" : ""}`}
          role="menuitem"
          aria-disabled={n.disabled || undefined}
          aria-haspopup={n.submenu ? "menu" : undefined}
          onMouseEnter={(e) => {
            if (n.submenu) {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setOpenSub(n.id);
              // Beside the row on the end side, overlapping it by 2 px.
              setSubPos({ left: endEdge(r) - 2 * inlineSign(), top: r.top - 6 });
            } else if (!isSub) {
              setOpenSub(null);
            }
          }}
          onClick={() => select(n)}
        >
          <span class="ot-chart-ctx-icon">{leading()}</span>
          <span class="ot-chart-ctx-label">{n.label}</span>
          {n.shortcut && <span class="ot-chart-ctx-shortcut" data-no-translate>{n.shortcut}</span>}
          {n.submenu && <SubmenuArrow />}
          {n.onRemove && (
            <button
              type="button"
              class="ot-chart-ctx-remove"
              aria-label="Remove"
              title="Remove"
              onClick={(e) => { e.stopPropagation(); props.onClose(); n.onRemove!(); }}
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 4h3v1h-1.04l-.88 9.64a1.5 1.5 0 0 1-1.5 1.36H6.42a1.5 1.5 0 0 1-1.5-1.36L4.05 5H3V4h3v-.5C6 2.67 6.67 2 7.5 2h3c.83 0 1.5.67 1.5 1.5V4ZM7.5 3a.5.5 0 0 0-.5.5V4h4v-.5a.5.5 0 0 0-.5-.5h-3ZM5.05 5l.87 9.55a.5.5 0 0 0 .5.45h5.17a.5.5 0 0 0 .5-.45L12.94 5h-7.9Z" /></svg>
            </button>
          )}
        </div>
      );
    });

  const subParent = (): Extract<CtxNode, { kind: "item" }> | undefined => {
    const id = openSub();
    if (!id) return undefined;
    return props.nodes.find((n) => n.kind === "item" && n.id === id) as Extract<CtxNode, { kind: "item" }> | undefined;
  };

  return (
    <>
      <div
        ref={fitMenuRef(() => ({ x: props.x, y: props.y, endX: props.endX, endY: props.endY }))}
        class="ot-chart-ctx-menu"
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
      >
        {renderItems(props.nodes, false)}
      </div>
      {subParent()?.submenu && (
        <div
          ref={fitMenuRef(() => ({ x: subPos().left, y: subPos().top }))}
          class="ot-chart-ctx-menu ot-chart-ctx-submenu"
          role="menu"
          onContextMenu={(e) => e.preventDefault()}
        >
          {renderItems(subParent()!.submenu!, true)}
        </div>
      )}
    </>
  );
}

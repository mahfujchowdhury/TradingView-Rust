/*
 * RightRailTabs — vertical strip on the far right of the chart that
 * switches the right-rail panel between Watchlist / Alerts / Object tree.
 *
 * Toggle: clicking the active tab clears the selection (collapses the
 * panel, leaves the strip visible).
 *
 * The buttons sit in a group stuck to the top and one stuck to the bottom
 * (right-rail-layout.ts). Dragging a button moves it: a placeholder shows
 * where it lands, in either group. A right-click on the toolbar lists its
 * buttons to show or hide them (#306).
 */
import { For, Show, createSignal, onCleanup } from "solid-js";
import { Portal } from "solid-js/web";
import { ChartContextMenu, type CtxNode } from "../chart/ChartContextMenu";
import { Icon } from "../../components/Icon";
import { Tooltip } from "../../components/Tooltip";
import { createPopover } from "../../components/popover";
import { translate, translateWith } from "../../i18n/translator";
import { PRODUCT_MENU, TOP_TABS, type Tab } from "../../data/right-rail-tabs";
import { COMMUNITY_ENABLED } from "../../data/community/api";
import { unread as communityUnread } from "../../data/community/notifications";
import { moveInLayout, railLayout, resetRailLayout, setHiddenInLayout, setRailLayout, type RailGroup } from "../../data/right-rail-layout";

const SHOWN_TABS = TOP_TABS.filter((t) => t.id !== "community" || COMMUNITY_ENABLED);
const TAB_BY_ID = new Map(SHOWN_TABS.map((t) => [t.id, t]));
const IDS = SHOWN_TABS.map((t) => t.id);
/** Pointer travel (px) before a press becomes a drag. */
const DRAG_START = 4;
const PLACEHOLDER = "\u0000placeholder";

type Props = {
  active: string | null;
  setActive: (id: string | null) => void;
  /** Buttons shown pressed without being the active panel tab (the
   *  screener split view while it is open). */
  pressed?: (id: string) => boolean;
  /** Buttons whose panel was collapsed (its "Collapse panel"): a dot at their left edge. */
  collapsed?: (id: string) => boolean;
};

type Drag = { id: string; x: number; y: number; group: RailGroup; index: number };

export function RightRailTabs(props: Props) {
  let topRef!: HTMLDivElement;
  let bottomRef!: HTMLDivElement;
  const [drag, setDrag] = createSignal<Drag | null>(null);
  const [menu, setMenu] = createSignal<{ x: number; y: number } | null>(null);
  // The products menu (grid button): a star pins its button to the rail.
  const [productsOpen, setProductsOpen] = createSignal(false);
  const [productsAnchor, setProductsAnchor] = createSignal<HTMLElement | null>(null);
  const layout = () => railLayout(IDS);
  const isHidden = (id: string) => !!layout().hidden?.includes(id);
  /** A hidden button's panel closes: the rail page, or the panel the button toggles (screener, editor…). */
  const closePanelOf = (id: string) => {
    if (props.active === id) props.setActive(null);
    else if (props.pressed?.(id)) props.setActive(id);
  };
  const toggleHidden = (id: string) => {
    const hide = !isHidden(id);
    const next = setHiddenInLayout(layout(), id, hide);
    if (next === layout()) return;
    setRailLayout(next);
    if (hide) closePanelOf(id);
  };
  const menuNodes = (): CtxNode[] => {
    const shownCount = IDS.length - (layout().hidden?.length ?? 0);
    const row = (id: string): CtxNode => {
      const shown = () => !isHidden(id);
      return {
        kind: "item",
        id,
        label: TAB_BY_ID.get(id)!.label,
        checked: shown,
        // The last shown button stays: the toolbar keeps a place to open this menu.
        disabled: !isHidden(id) && shownCount <= 1,
        keepOpen: true,
        onSelect: () => toggleHidden(id),
      };
    };
    const { top, bottom } = layout();
    return [
      ...top.map(row),
      ...(bottom.length ? [{ kind: "separator" } as CtxNode, ...bottom.map(row)] : []),
      { kind: "separator" },
      { kind: "item", id: "reset", label: "Reset to default", onSelect: resetRailLayout },
    ];
  };
  const productsPopover = createPopover(() => productsAnchor(), {
    onClose: () => setProductsOpen(false),
    placement: false,
    active: () => productsOpen(),
  });
  /** Places the products menu against the grid button's start side (physical left: the rail stays on the right). */
  const placeProductsMenu = (el: HTMLElement) => {
    productsPopover(el);
    queueMicrotask(() => {
      const a = productsAnchor()?.getBoundingClientRect();
      if (!a) return;
      const H = document.documentElement.clientHeight;
      const max = H - 8;
      let h = el.getBoundingClientRect().height;
      if (h > max) {
        el.style.maxHeight = `${max}px`;
        el.style.overflowY = "auto";
        h = max;
      }
      el.style.left = `${Math.max(4, a.left - el.offsetWidth - 6)}px`;
      el.style.top = `${Math.max(4, Math.min(a.bottom - h, H - h - 4))}px`;
    });
  };
  /** The menu's sections, without the buttons this build does not have (Community off). */
  const productGroups = () =>
    PRODUCT_MENU.map((g) => ({ title: g.title, tabs: g.ids.map((id) => TAB_BY_ID.get(id)).filter((t): t is Tab => !!t) })).filter(
      (g) => g.tabs.length > 0,
    );

  /** A drag just ended on a button: its click is not a selection. */
  let swallowClick = false;
  let stopDrag: (() => void) | null = null;
  onCleanup(() => stopDrag?.());

  const select = (id: string) => {
    if (swallowClick) return;
    if (id === "products-button") {
      setProductsOpen((open) => !open);
      return;
    }
    if (TAB_BY_ID.get(id)?.comingSoon) return;
    props.setActive(props.active === id ? null : id);
  };

  /** Press on a button: past DRAG_START it drags. The drop slots are read
   *  from the buttons' places when the drag starts. */
  function onPointerDown(e: PointerEvent, id: string) {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let slots: { group: RailGroup; mid: number }[] = [];
    let split = 0;
    let started = false;
    const target = (y: number): { group: RailGroup; index: number } => {
      const group: RailGroup = y > split ? "bottom" : "top";
      return { group, index: slots.filter((s) => s.group === group && s.mid < y).length };
    };
    const onMove = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_START) return;
        started = true;
        const read = (el: HTMLElement, group: RailGroup) =>
          [...el.querySelectorAll<HTMLElement>("[data-rail-id]")]
            .filter((b) => b.dataset.railId !== id)
            .map((b) => {
              const r = b.getBoundingClientRect();
              return { group, mid: r.top + r.height / 2, top: r.top, bottom: r.bottom };
            });
        const top = read(topRef, "top");
        const bottom = read(bottomRef, "bottom");
        slots = [...top, ...bottom];
        // Between the groups: the middle of the free space.
        const topEnd = top.length ? top[top.length - 1].bottom : topRef.getBoundingClientRect().top;
        const bottomStart = bottom.length ? bottom[0].top : bottomRef.getBoundingClientRect().bottom;
        split = (topEnd + bottomStart) / 2;
        document.body.style.cursor = "grabbing";
      }
      setDrag({ id, x: ev.clientX, y: ev.clientY, ...target(ev.clientY) });
    };
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey, true);
      stopDrag = null;
      const d = drag();
      setDrag(null);
      if (!started) return;
      document.body.style.cursor = "";
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 0);
      if (commit && d) setRailLayout(moveInLayout(layout(), d.id, d.group, d.index));
    };
    const onUp = () => finish(true);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !started) return;
      ev.stopPropagation();
      finish(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey, true);
    stopDrag = () => finish(false);
  }

  /** A group's buttons while dragging: the dragged one out, the placeholder in. */
  const entries = (group: RailGroup) => {
    const d = drag();
    const ids = layout()[group].filter((id) => id !== d?.id && !isHidden(id));
    if (d?.group === group) ids.splice(d.index, 0, PLACEHOLDER);
    return ids;
  };

  const renderTab = (t: Tab) => {
    const isActive = () => props.active === t.id || !!props.pressed?.(t.id) || (t.id === "products-button" && productsOpen());
    const comingSoon = () => !!t.comingSoon;
    const label = () => (comingSoon() ? translateWith("{0} — coming soon", translate(t.label)) : t.label);
    return (
      <Tooltip text={label()} side="left">
        <button
          type="button"
          data-name={t.id}
          data-rail-id={t.id}
          ref={t.id === "products-button" ? setProductsAnchor : undefined}
          aria-label={label()}
          aria-pressed={isActive()}
          aria-disabled={comingSoon()}
          class={"ot-toolbar-button right-rail-tab" + (isActive() ? " active" : "")}
          classList={{ "is-collapsed": !!props.collapsed?.(t.id), "is-coming-soon": comingSoon() }}
          onPointerDown={(e) => onPointerDown(e, t.id)}
          onClick={() => select(t.id)}
        >
          {t.iconName && <Icon name={t.iconName} size={44} />}
          {t.id === "community" && communityUnread() > 0 && <span class="right-rail-tab-dot" aria-label={`${communityUnread()} unread`} />}
        </button>
      </Tooltip>
    );
  };
  const renderEntry = (id: string) => (id === PLACEHOLDER ? <div class="right-rail-drop-slot" aria-hidden="true" /> : renderTab(TAB_BY_ID.get(id)!));

  const renderProduct = (t: Tab) => {
    const shown = () => !isHidden(t.id);
    const comingSoon = () => !!t.comingSoon;
    const favoriteLabel = () => translate(shown() ? "Remove from favorites" : "Add to favorites");
    return (
      <div class="right-rail-products-row" classList={{ "is-coming-soon": comingSoon() }}>
        <button
          type="button"
          role="menuitem"
          class="right-rail-products-open"
          aria-disabled={comingSoon()}
          onClick={() => {
            setProductsOpen(false);
            if (!comingSoon()) props.setActive(t.id);
          }}
        >
          {t.iconName && <Icon name={t.iconName} size={34} />}
          <span class="ot-menu-item__label">{translate(t.label)}</span>
        </button>
        <Tooltip text={favoriteLabel()} side="top">
          <button
            type="button"
            role="menuitemcheckbox"
            class="right-rail-products-star"
            aria-label={favoriteLabel()}
            aria-checked={shown()}
            onClick={() => toggleHidden(t.id)}
          >
            <Icon name={shown() ? "draw-remove-from-favorites" : "draw-add-to-favorites"} size={20} />
          </button>
        </Tooltip>
      </div>
    );
  };

  return (
    <nav
      class="right-rail-tabs"
      classList={{ "is-dragging": !!drag() }}
      aria-label="Right rail"
      onContextMenu={(e) => {
        e.preventDefault();
        if (!drag()) setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div class="right-rail-tabs-group" ref={topRef}>
        <For each={entries("top")}>{renderEntry}</For>
      </div>
      <div class="right-rail-tabs-spacer" />
      <div class="right-rail-tabs-group" ref={bottomRef}>
        <For each={entries("bottom")}>{renderEntry}</For>
      </div>
      <Show when={productsOpen()}>
        <Portal>
          <div ref={placeProductsMenu} class="ot-popover right-rail-products-menu" role="menu" aria-label={translate("Products")}>
            <For each={productGroups()}>
              {(group) => (
                <>
                  <div class="ot-popover__section-title">{translate(group.title)}</div>
                  <For each={group.tabs}>{renderProduct}</For>
                </>
              )}
            </For>
          </div>
        </Portal>
      </Show>
      <Show when={menu()}>
        {(m) => (
          <Portal>
            <ChartContextMenu x={m().x} y={m().y} endX nodes={menuNodes()} onClose={() => setMenu(null)} />
          </Portal>
        )}
      </Show>
      <Show when={drag()}>
        {(d) => (
          <div class="right-rail-ghost" style={{ left: `${d().x - 22}px`, top: `${d().y - 22}px` }} aria-hidden="true">
            <Show when={TAB_BY_ID.get(d().id)?.iconName}>{(name) => <Icon name={name()} size={44} />}</Show>
          </div>
        )}
      </Show>
    </nav>
  );
}

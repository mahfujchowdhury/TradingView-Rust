/*
 * The Pine editor docked in the right split view, like the Screener, Macro
 * Maps and Yield Curves panels: a resizable panel beside the chart (full
 * screen hides the main layout, Escape restores it). The bottom drawer is the
 * same editor under the chart (App), chosen from its header's dock button.
 */
import { Show, onCleanup, onMount } from "solid-js";
import { PINE_EDITOR_MIN_WIDTH, pineEditorPanel } from "../../data/pine-editor-store";
import type { DetachMode } from "./detached-editor";
import { PineEditorPanel } from "./PineEditorPanel";

type Props = {
  theme: "dark" | "light";
  indicators: string[];
  onToggleIndicator: (id: string) => void;
  onAddIndicator: (id: string) => void;
  onOpenEditor: (where: "in-place" | DetachMode) => void;
};

export function PineEditorSidePanel(props: Props) {
  const fullscreen = () => pineEditorPanel.fullscreen();
  const overlay = () => pineEditorPanel.mode() === "overlay";

  function beginResize(e: MouseEvent): void {
    e.preventDefault();
    const startX = e.clientX;
    const startW = pineEditorPanel.width();
    const maxW = () => Math.max(PINE_EDITOR_MIN_WIDTH, document.documentElement.clientWidth - 360);
    const onMove = (ev: MouseEvent) => pineEditorPanel.setWidth(Math.min(maxW(), startW + (startX - ev.clientX)));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      pineEditorPanel.setWidth(pineEditorPanel.width(), true);
    };
    document.body.style.cursor = "ew-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !fullscreen()) return;
      if (document.querySelector(".ot-popover,[role=dialog]")) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input,textarea,select,[contenteditable=true]")) return;
      e.preventDefault();
      pineEditorPanel.setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));
  });

  return (
    <div
      class="scr-split pine-editor-split"
      classList={{ "is-fullscreen": fullscreen(), "is-overlay": overlay() && !fullscreen() }}
      style={fullscreen() ? undefined : { width: `${pineEditorPanel.width()}px` }}
    >
      <Show when={!fullscreen()}>
        <div class="scr-resizer" role="separator" aria-orientation="vertical" onMouseDown={beginResize} />
      </Show>
      <PineEditorPanel
        theme={props.theme}
        indicators={props.indicators}
        onToggleIndicator={props.onToggleIndicator}
        onAddIndicator={props.onAddIndicator}
        onClose={() => pineEditorPanel.setOpen(false)}
        onOpenEditor={(where) => props.onOpenEditor(where)}
      />
    </div>
  );
}

/*
 * PineEditorMenu — the dropdown opened from the script-name button: Save, copy / rename / move to the bottom panel,
 * then Create new / Built-in and Share, a "Recently used" script list with the current one highlighted, then
 * open/export/import and delete. Rows carry the reference app's 24 px stroke icons and their hotkeys; the same
 * .ot-popover shell as the app's other menus.
 *
 * A built-in shown read-only (reference rules): "Make a copy…" stays, "Rename…" is disabled; it cannot be deleted
 * either. "Built-in…" opens the list of built-in sources; "Open script…" (Ctrl+O) the list of every stored script.
 */
import { For, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type { ScriptMeta } from "../../data/script-store";
import { createPopover } from "../../components/popover";
import { Icon } from "../../components/Icon";
import { builtinScriptRows } from "./builtin-sources";

type Props = {
  /** The script name button the menu opens from. */
  anchor: HTMLElement;
  scriptsList: ScriptMeta[];
  currentId: string;
  /** The current script is a built-in shown read-only. */
  readOnly?: boolean;
  /** Flush the editor's pending autosave (the top "Save script" row). */
  onSave: () => void;
  onSelect: (id: string) => void;
  onCopy: () => void;
  /** A new Community post with the script (Technical Analysis). */
  onShare?: () => void;
  onRename: () => void;
  /** "Move script to bottom": the right panel docked under the chart (hidden when it already is). */
  onMoveToBottom?: () => void;
  onCreateNew: () => void;
  onBuiltin: () => void;
  /** "Open script…": the list of every stored script (#419). */
  onOpen: () => void;
  onExport: () => void;
  onImport: () => void;
  onDelete: () => void;
  onClose: () => void;
};

export function PineEditorMenu(props: Props) {
  // The script name button toggles the menu itself.
  const popover = createPopover(() => props.anchor, {
    onClose: () => props.onClose(),
    placement: { side: "above", gap: 6 },
    insideSelector: ".oak-panel__name-btn",
    escape: "pass",
    on: { target: "window", capture: false },
  });

  const item = (
    label: string,
    action: () => void,
    opts: { icon?: string; hotkey?: string; danger?: boolean; disabled?: boolean } = {},
  ) => (
    <button
      type="button"
      role="menuitem"
      class={`ot-menu-item${opts.danger ? " oak-script-menu__danger" : ""}${opts.disabled ? " ot-menu-item--disabled" : ""}`}
      disabled={opts.disabled}
      aria-disabled={opts.disabled}
      onClick={() => {
        if (opts.disabled) return;
        action();
        props.onClose();
      }}
    >
      <Show when={opts.icon}>
        {(name) => (
          <span class="ot-menu-item__icon" aria-hidden="true">
            <Icon name={name()} size={24} />
          </span>
        )}
      </Show>
      <span class="ot-menu-item__label">{label}</span>
      <Show when={opts.hotkey}>
        <span class="ot-menu-item__hotkey" data-no-translate>{opts.hotkey}</span>
      </Show>
    </button>
  );

  return (
    <Portal>
      <div ref={popover} class="ot-popover oak-script-menu" role="menu" aria-label="Script menu">
        {item("Save script", props.onSave, { icon: "scr-save", hotkey: "Ctrl + S" })}
        {item("Make a copy…", props.onCopy, { icon: "pm-copy" })}
        {item("Rename…", props.onRename, { icon: "pm-rename", disabled: props.readOnly })}
        <Show when={props.onMoveToBottom}>
          {item("Move script to bottom", props.onMoveToBottom!, { icon: "pm-move-bottom" })}
        </Show>
        <div class="ot-popover__divider" />
        {item("Create new indicator", props.onCreateNew, { icon: "pm-plus" })}
        <Show when={builtinScriptRows().length > 0}>{item("Built-in…", props.onBuiltin, { icon: "pm-builtin" })}</Show>
        <Show when={props.onShare}>{item("Share to Community…", props.onShare!, { icon: "pm-share" })}</Show>
        <div class="ot-popover__divider" />
        <Show when={props.scriptsList.length > 0}>
          <div class="oak-script-menu__section">Recently used</div>
          <For each={props.scriptsList}>
            {(s) => (
              <button
                type="button"
                role="menuitem"
                class={`ot-menu-item${s.id === props.currentId ? " ot-menu-item--current" : ""}`}
                onClick={() => {
                  props.onSelect(s.id);
                  props.onClose();
                }}
              >
                <span class="ot-menu-item__label">{s.name}</span>
              </button>
            )}
          </For>
          <div class="ot-popover__divider" />
        </Show>
        {item("Open script…", props.onOpen, { icon: "pm-folder", hotkey: "Ctrl + O" })}
        {item("Export script…", props.onExport, { icon: "pm-export" })}
        {item("Import script…", props.onImport, { icon: "pm-import" })}
        <div class="ot-popover__divider" />
        {item("Delete script", props.onDelete, { icon: "pm-trash", danger: true, disabled: props.readOnly })}
      </div>
    </Portal>
  );
}